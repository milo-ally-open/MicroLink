import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Copy, ExternalLink, Eye, File, FileCode2, Folder, FolderOpen, Link2, LoaderCircle, Minus, Paperclip, Pencil, Plus, RefreshCw, Save, X } from "lucide-react";
import type { RemoteConnectionProfile, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceWatchTarget, WorkspaceFolderAssociation } from "@shared/contracts/workspace";
import { workspaceFolderKey, type ProjectWorkspace } from "../../model";
import { useI18n } from "../../i18n";
import { FileTypeIcon } from "../FileTypeIcon";
import { ConfirmDialog, type ConfirmDialogRequest } from "../ConfirmDialog";
import { CodeEditorSurface } from "./CodeEditorSurface";
import { WorkspaceFilePreview as PreviewSurface } from "./WorkspaceFilePreview";
import { TurnChangesPanel } from "../TurnChanges";
import type { TurnChangedFile } from "../../workspaceTurnDiff";
import "./workspace.css";

const MarkdownEditorSurface = lazy(() => import("./MarkdownEditorSurface").then((module) => ({ default: module.MarkdownEditorSurface })));
const NotebookEditorSurface = lazy(() => import("./NotebookEditorSurface").then((module) => ({ default: module.NotebookEditorSurface })));
const DEFAULT_ZOOM_PERCENT = 80;
const MIN_ZOOM_PERCENT = 30;
const MAX_ZOOM_PERCENT = 250;
const WORKSPACE_TREE_ROW_HEIGHT = 29;
const WORKSPACE_TREE_OVERSCAN = 12;
const WORKSPACE_TREE_TOP_OFFSET = 33;

interface Props {
  workspaces: ProjectWorkspace[];
  activeWorkspace: ProjectWorkspace | null;
  openRequest?: { requestId: string; workspaceId: string; folderIndex: number; relativePath: string } | null;
  externalOpenRequest?: { requestId: string; path: string } | null;
  changesRequest?: { requestId: string; workspaceId: string; files: TurnChangedFile[]; selectedKey?: string } | null;
  onAddFileToChat?: (request: { id: string; workspaceId: string; folderIndex: number; relativePath: string }) => void;
  onInsertPathToChat?: (request: { id: string; text: string }) => void;
  onToast?: (text: string) => void;
}

interface FileContextMenuState {
  x: number;
  y: number;
  workspaceId: string;
  folderIndex: number;
  relativePath: string;
  isDirectory: boolean;
  isRemote: boolean;
  absolutePath: string;
}

function folderLabel(folder: string): string {
  const normalized = folder.replace(/[\\/]+$/, "");
  return normalized.split(/[\\/]/).at(-1) || folder;
}

function workspaceAssociations(workspace: ProjectWorkspace | null): WorkspaceFolderAssociation[] {
  if (!workspace) return [];
  return workspace.folderAssociations ?? workspace.folders.map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder }));
}

function rootReference(association: WorkspaceFolderAssociation): string {
  return association.kind === "local" ? association.path : `ssh://${association.connectionId}${association.path}#${association.id}`;
}

function rootReferences(workspace: ProjectWorkspace): string[] {
  return workspaceAssociations(workspace).map(rootReference);
}

function rootDisplay(association: WorkspaceFolderAssociation, connections: RemoteConnectionProfile[]): string {
  if (association.kind === "local") return association.path;
  const connection = connections.find((item) => item.id === association.connectionId);
  return `${connection?.name ?? association.connectionId.slice(0, 8)}:${association.path}`;
}

function absoluteFilePath(folder: string, relativePath: string): string {
  const separator = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  const root = folder.replace(/[\\/]+$/, "");
  return `${root}${separator}${relativePath.replace(/[\\/]/g, separator)}`;
}

function folderKey(folder: string): string {
  return workspaceFolderKey(folder);
}

function relativePathKey(relativePath: string, folder: string): string {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  const windowsPath = /^(?:[a-zA-Z]:[\\/]|\\\\)/.test(folder);
  return windowsPath ? normalized.toLowerCase() : normalized;
}

function parentRelativePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/").replace(/\/$/, "");
  const separatorIndex = normalized.lastIndexOf("/");
  return separatorIndex < 0 ? "" : normalized.slice(0, separatorIndex);
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

interface WorkspaceTreeRow {
  entry: WorkspaceFileEntry;
  depth: number;
}

interface PickerOption {
  value: string;
  label: string;
  title?: string;
}

function WorkspacePicker({ label, value, options, disabled = false, onSelect }: {
  label: string;
  value: string;
  options: PickerOption[];
  disabled?: boolean;
  onSelect: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = `workspace-picker-${useId()}`;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const selected = options.find((option) => option.value === value);
  return <div className="workspace-picker" ref={rootRef}>
    <button
      type="button"
      className="workspace-picker-trigger"
      role="combobox"
      aria-label={label}
      aria-haspopup="listbox"
      aria-controls={listId}
      aria-expanded={open}
      disabled={disabled || options.length === 0}
      title={selected?.title ?? selected?.label ?? label}
      onClick={() => setOpen((current) => !current)}
    >
      <span>{selected?.label ?? label}</span><ChevronDown size={13} />
    </button>
    {open && <div id={listId} className="workspace-picker-menu" role="listbox" aria-label={label}>
      {options.map((option) => <button
        type="button"
        role="option"
        aria-selected={option.value === value}
        className="workspace-picker-option"
        key={option.value}
        title={option.title ?? option.label}
        onClick={() => { onSelect(option.value); setOpen(false); }}
      >{option.label}</button>)}
    </div>}
  </div>;
}

function flattenWorkspaceTree(
  rootEntries: WorkspaceFileEntry[],
  childEntries: Record<string, WorkspaceFileEntry[]>,
  expandedDirectories: Set<string>
): WorkspaceTreeRow[] {
  const rows: WorkspaceTreeRow[] = [];
  const visit = (entries: WorkspaceFileEntry[], depth: number) => {
    for (const entry of entries) {
      rows.push({ entry, depth });
      if (entry.kind === "directory" && expandedDirectories.has(entry.relativePath) && depth < 64) {
        visit(childEntries[entry.relativePath] ?? [], depth + 1);
      }
    }
  };
  visit(rootEntries, 0);
  return rows;
}

export function FileWorkbench({ workspaces, activeWorkspace, openRequest, externalOpenRequest, changesRequest, onAddFileToChat, onInsertPathToChat, onToast }: Props) {
  const { language, t } = useI18n();
  const workspaceWatchId = useId();
  const [workspaceId, setWorkspaceId] = useState(activeWorkspace?.id ?? "");
  const [folderIndex, setFolderIndex] = useState(0);
  const [entries, setEntries] = useState<WorkspaceFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [childEntries, setChildEntries] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [expandedDirectories, setExpandedDirectories] = useState<Set<string>>(() => new Set());
  const [loadingDirectories, setLoadingDirectories] = useState<Set<string>>(() => new Set());
  const [directoryErrors, setDirectoryErrors] = useState<Record<string, string>>({});
  const [createDirectory, setCreateDirectory] = useState("");
  const [activeFile, setActiveFile] = useState<WorkspaceFileEntry | null>(null);
  const [externalFilePath, setExternalFilePath] = useState<string | null>(null);
  const [preview, setPreview] = useState<WorkspaceFilePreview | null>(null);
  const [notebookSourceMode, setNotebookSourceMode] = useState(false);
  const [content, setContent] = useState("");
  const [zoomPercent, setZoomPercent] = useState(DEFAULT_ZOOM_PERCENT);
  const [revision, setRevision] = useState(0);
  const [modifiedAt, setModifiedAt] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [externalChange, setExternalChange] = useState(false);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmDialogRequest | null>(null);
  const [opening, setOpening] = useState(false);
  const [fileError, setFileError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [fileListScrollTop, setFileListScrollTop] = useState(0);
  const [fileListViewportHeight, setFileListViewportHeight] = useState(480);
  const [remoteConnections, setRemoteConnections] = useState<RemoteConnectionProfile[]>([]);
  const [workbenchView, setWorkbenchView] = useState<"files" | "changes">("files");
  const [fileContextMenu, setFileContextMenu] = useState<FileContextMenuState | null>(null);
  const fileListRef = useRef<HTMLDivElement>(null);
  const activeFileRowRef = useRef<HTMLButtonElement>(null);
  const directoryContextId = useRef(0);
  const watchSequence = useRef(0);
  const directorySequence = useRef(0);
  const directoryRequests = useRef(new Map<string, number>());
  const fileRequestId = useRef(0);
  const processedOpenRequest = useRef("");
  const openEntryRef = useRef<(entry: WorkspaceFileEntry) => Promise<void>>(async () => undefined);
  const contentRef = useRef("");
  const savedContentRef = useRef("");
  const activeFileLocationRef = useRef<{ workspaceId: string; folderPath: string; filePath: string } | null>(null);
  const dirtyRef = useRef(false);
  const revisionRef = useRef("");
  const modifiedAtRef = useRef(0);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const saveRef = useRef<(overwriteExternal?: boolean) => Promise<void>>(async () => undefined);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workspaceChangeHandlerRef = useRef<(change: WorkspaceFileChange) => Promise<void>>(async () => undefined);
  const saveTargetRef = useRef<{ workspaceId: string; folderPath: string; filePath: string } | null>(null);
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const activeWorkspaceIdRef = useRef(activeWorkspace?.id ?? "");
  const workspaceFolderSnapshotsRef = useRef(new Map(workspaces.map((item) => [item.id, rootReferences(item)])));

  const showFileContextMenu = (event: MouseEvent, relativePath: string, isDirectory: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    if (!workspaceId || !selectedAssociation) return;
    const rootPath = selectedAssociation.path;
    const absolutePath = selectedAssociation.kind === "remote"
      ? `${rootPath.replace(/\/$/, "")}${relativePath ? `/${relativePath.replace(/\\/g, "/")}` : ""}`
      : absoluteFilePath(rootPath, relativePath);
    setFileContextMenu({ x: Math.max(6, Math.min(event.clientX, window.innerWidth - 260)), y: Math.max(6, Math.min(event.clientY, window.innerHeight - (isDirectory ? 170 : 200))), workspaceId, folderIndex, relativePath, isDirectory, isRemote: selectedAssociation.kind === "remote", absolutePath });
  };

  const runFileContextAction = async (action: "explorer" | "saveAs" | "copyPath" | "addToChat" | "relativePath" | "absolutePath") => {
    const target = fileContextMenu;
    if (!target) return;
    setFileContextMenu(null);
    try {
      if (action === "explorer") await window.core.openWorkspacePathInExplorer(target.workspaceId, target.folderIndex, target.relativePath);
      else if (action === "saveAs") {
        const saved = await window.core.saveWorkspaceFileAs(target.workspaceId, target.folderIndex, target.relativePath);
        if (saved) onToast?.(t("workbenchSavedAs"));
      } else if (action === "copyPath") {
        await window.vibestudio.writeTerminalClipboard(target.absolutePath);
        onToast?.(t("workbenchPathCopied"));
      } else if (action === "addToChat" && !target.isDirectory) {
        onAddFileToChat?.({ id: crypto.randomUUID(), workspaceId: target.workspaceId, folderIndex: target.folderIndex, relativePath: target.relativePath });
      } else if (action === "relativePath") {
        onInsertPathToChat?.({ id: crypto.randomUUID(), text: target.relativePath || "." });
      } else if (action === "absolutePath") {
        onInsertPathToChat?.({ id: crypto.randomUUID(), text: target.absolutePath });
      }
    } catch (error) {
      onToast?.(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (!fileContextMenu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".workspace-file-context-menu")) setFileContextMenu(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setFileContextMenu(null); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [fileContextMenu]);

  const workspace = useMemo(() => workspaces.find((item) => item.id === workspaceId) ?? null, [workspaces, workspaceId]);
  const associations = useMemo(() => workspaceAssociations(workspace), [workspace]);
  const folders = useMemo(() => associations.map(rootReference), [associations]);
  const selectedFolder = folders[folderIndex] ?? "";
  const selectedAssociation = associations[folderIndex] ?? null;
  const selectedFolderDisplay = selectedAssociation ? rootDisplay(selectedAssociation, remoteConnections) : "";
  const folderWatchSignature = folders.map(folderKey).join("\0");
  const workspaceWatchTargets = useMemo<WorkspaceWatchTarget[]>(() => {
    const targets = new Map<string, WorkspaceWatchTarget>();
    folders.forEach((_folder, index) => targets.set(`${index}:`, { folderIndex: index, relativePath: "" }));
    for (const relativePath of expandedDirectories) {
      targets.set(`${folderIndex}:${relativePath}`, { folderIndex, relativePath });
    }
    const location = activeFileLocationRef.current;
    if (activeFile && location?.workspaceId === workspaceId && folderKey(location.folderPath) === folderKey(selectedFolder)) {
      const relativePath = parentRelativePath(activeFile.relativePath);
      targets.set(`${folderIndex}:${relativePath}`, { folderIndex, relativePath });
    }
    return [...targets.values()];
  }, [workspaceId, folderWatchSignature, folderIndex, selectedFolder, expandedDirectories, activeFile?.relativePath]);
  const workspaceWatchTargetSignature = workspaceWatchTargets.map((target) => `${target.folderIndex}:${target.relativePath}`).join("\0");
  const activeFileAssociation = activeFileLocationRef.current
    ? associations.find((association) => folderKey(rootReference(association)) === folderKey(activeFileLocationRef.current!.folderPath)) ?? null
    : null;
  const currentAbsoluteFilePath = externalFilePath ?? (activeFile && activeFileLocationRef.current
    ? absoluteFilePath(activeFileAssociation ? rootDisplay(activeFileAssociation, remoteConnections) : activeFileLocationRef.current.folderPath, activeFile.relativePath)
    : "");
  const treeRows = useMemo(() => flattenWorkspaceTree(entries, childEntries, expandedDirectories), [entries, childEntries, expandedDirectories]);
  const visibleTreeStart = Math.min(treeRows.length, Math.max(0, Math.floor((fileListScrollTop - WORKSPACE_TREE_TOP_OFFSET) / WORKSPACE_TREE_ROW_HEIGHT) - WORKSPACE_TREE_OVERSCAN));
  const visibleTreeEnd = Math.min(treeRows.length, Math.max(visibleTreeStart, Math.ceil((fileListScrollTop + fileListViewportHeight - WORKSPACE_TREE_TOP_OFFSET) / WORKSPACE_TREE_ROW_HEIGHT) + WORKSPACE_TREE_OVERSCAN));
  const visibleTreeRows = treeRows.slice(visibleTreeStart, Math.max(visibleTreeStart, visibleTreeEnd));
  const isNotebookFile = activeFile?.name.toLowerCase().endsWith(".ipynb") ?? false;
  const isMarkdownFile = !externalFilePath && activeFile?.kind === "text" && /\.(?:md|markdown|mkd|mdown)$/i.test(activeFile.name);
  const canSaveActiveFile = !externalFilePath && (activeFile?.kind === "text" || (isNotebookFile && notebookSourceMode));
  const canZoomActiveFile = Boolean(activeFile && activeFile.kind !== "unsupported" && preview?.kind !== "audio");
  saveTargetRef.current = activeFile && canSaveActiveFile && activeFileLocationRef.current
    ? activeFileLocationRef.current
    : null;

  useEffect(() => {
    let cancelled = false;
    void window.core.listRemoteConnections().then((items) => { if (!cancelled) setRemoteConnections(items); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [workspaces]);

  const loadDirectory = useCallback(async (directoryPath: string) => {
    const id = ++directorySequence.current;
    const contextId = directoryContextId.current;
    directoryRequests.current.set(directoryPath, id);
    if (!workspaceId || !selectedFolder) {
      if (directoryPath === "") {
        setEntries([]);
        setLoadError("");
        setLoading(false);
      }
      return;
    }
    setLoadingDirectories((current) => new Set(current).add(directoryPath));
    if (directoryPath === "") {
      setLoading(true);
      setLoadError("");
    }
    try {
      const result = await window.core.listWorkspaceDirectory(workspaceId, folderIndex, directoryPath);
      if (directoryContextId.current !== contextId || directoryRequests.current.get(directoryPath) !== id) return;
      if (directoryPath === "") setEntries(result);
      else setChildEntries((current) => ({ ...current, [directoryPath]: result }));
      setDirectoryErrors((current) => {
        if (!current[directoryPath]) return current;
        const next = { ...current };
        delete next[directoryPath];
        return next;
      });
    } catch (error) {
      if (directoryContextId.current !== contextId || directoryRequests.current.get(directoryPath) !== id) return;
      const message = error instanceof Error ? error.message : String(error);
      if (directoryPath === "") setLoadError(message);
      else setDirectoryErrors((current) => ({ ...current, [directoryPath]: message }));
    } finally {
      if (directoryContextId.current === contextId && directoryRequests.current.get(directoryPath) === id) {
        setLoadingDirectories((current) => {
          const next = new Set(current);
          next.delete(directoryPath);
          return next;
        });
        if (directoryPath === "") setLoading(false);
      }
    }
  }, [workspaceId, folderIndex, selectedFolder]);

  const refresh = useCallback(async () => {
    const directories = ["", ...expandedDirectories];
    await Promise.all([...new Set(directories)].map((directory) => loadDirectory(directory)));
  }, [expandedDirectories, loadDirectory]);

  useEffect(() => {
    directoryContextId.current += 1;
    directoryRequests.current.clear();
    setFileListScrollTop(0);
    if (fileListRef.current) fileListRef.current.scrollTop = 0;
    setEntries([]);
    setChildEntries({});
    setExpandedDirectories(new Set());
    setLoadingDirectories(new Set());
    setDirectoryErrors({});
    setCreateDirectory("");
    if (workspaceId && selectedFolder) void loadDirectory("");
    else {
      setLoadError("");
      setLoading(false);
    }
  }, [workspaceId, folderIndex, selectedFolder, loadDirectory]);

  useEffect(() => {
    const list = fileListRef.current;
    if (!list) return;
    const updateHeight = () => setFileListViewportHeight(list.clientHeight || 480);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(list);
    return () => observer.disconnect();
  }, [workspaceId]);

  function toggleDirectory(entry: WorkspaceFileEntry) {
    setCreateDirectory(entry.relativePath);
    const expanded = expandedDirectories.has(entry.relativePath);
    setExpandedDirectories((current) => {
      const next = new Set(current);
      if (expanded) next.delete(entry.relativePath);
      else next.add(entry.relativePath);
      return next;
    });
    if (!expanded && !Object.hasOwn(childEntries, entry.relativePath)) void loadDirectory(entry.relativePath);
  }

  function resetOpenFile() {
    fileRequestId.current += 1;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    setActiveFile(null);
    setExternalFilePath(null);
    setPreview(null);
    setNotebookSourceMode(false);
    activeFileLocationRef.current = null;
    contentRef.current = "";
    savedContentRef.current = "";
    revisionRef.current = "";
    modifiedAtRef.current = 0;
    setContent("");
    setZoomPercent(DEFAULT_ZOOM_PERCENT);
    dirtyRef.current = false;
    setDirty(false);
    setSaving(false);
    setFileError("");
    setOpening(false);
    setModifiedAt(0);
    modifiedAtRef.current = 0;
    revisionRef.current = "";
    setExternalChange(false);
  }

  function updateContent(value: string) {
    contentRef.current = value;
    const nextDirty = value !== savedContentRef.current;
    dirtyRef.current = nextDirty;
    setContent(value);
    setDirty(nextDirty);
    setFileError("");
  }

  async function flushPendingSave(): Promise<boolean> {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    if (saveInFlightRef.current) await saveInFlightRef.current;
    if (dirtyRef.current && !saveInFlightRef.current) await saveRef.current();
    return !dirtyRef.current;
  }

  useEffect(() => {
    let cancelled = false;
    const synchronizeWorkspace = async () => {
      const nextId = activeWorkspace?.id ?? "";
      if (!activeWorkspace) return;
      const workspaceChanged = activeWorkspaceIdRef.current !== nextId;
      const targetWorkspaceId = workspaceChanged ? nextId : workspaceId;
      const selectedWorkspace = workspaces.find((item) => item.id === targetWorkspaceId);
      const nextFolders = selectedWorkspace ? rootReferences(selectedWorkspace) : [];
      const previousFolders = workspaceFolderSnapshotsRef.current.get(targetWorkspaceId) ?? [];
      const previousFolderKeys = new Set(previousFolders.map(folderKey));
      const addedFolderIndex = nextFolders.findIndex((folder) => !previousFolderKeys.has(folderKey(folder)));
      const previousSelectedFolder = activeFileLocationRef.current?.workspaceId === targetWorkspaceId
        ? activeFileLocationRef.current.folderPath
        : previousFolders[folderIndex] ?? selectedFolder;
      const selectedFolderNextIndex = previousSelectedFolder ? nextFolders.findIndex((folder) => folderKey(folder) === folderKey(previousSelectedFolder)) : -1;
      const selectedFolderRemoved = Boolean(previousSelectedFolder && targetWorkspaceId === workspaceId && selectedFolderNextIndex < 0);
      const selectedFolderMoved = Boolean(previousSelectedFolder && targetWorkspaceId === workspaceId && selectedFolderNextIndex >= 0 && selectedFolderNextIndex !== folderIndex);
      if ((workspaceChanged || addedFolderIndex >= 0 || selectedFolderRemoved || selectedFolderMoved) && dirtyRef.current) {
        if (!(await flushPendingSave()) || cancelled) return;
      }
      if (cancelled) return;
      if (workspaceChanged) {
        activeWorkspaceIdRef.current = nextId;
        for (const item of workspaces) workspaceFolderSnapshotsRef.current.set(item.id, rootReferences(item));
        setWorkspaceId(nextId);
        setFolderIndex(addedFolderIndex >= 0 ? addedFolderIndex : 0);
        resetOpenFile();
        return;
      }
      if (addedFolderIndex >= 0) {
        for (const item of workspaces) workspaceFolderSnapshotsRef.current.set(item.id, rootReferences(item));
        setFolderIndex(addedFolderIndex);
        resetOpenFile();
        return;
      }
      for (const item of workspaces) workspaceFolderSnapshotsRef.current.set(item.id, rootReferences(item));
      if (selectedFolderRemoved) {
        setFolderIndex(0);
        resetOpenFile();
      } else if (selectedFolderMoved) {
        setFolderIndex(selectedFolderNextIndex);
        resetOpenFile();
      }
    };
    void synchronizeWorkspace();
    return () => { cancelled = true; };
  }, [activeWorkspace, workspaces, workspaceId, selectedFolder, dirty]);

  useEffect(() => {
    if (!changesRequest) return;
    let cancelled = false;
    void (async () => {
      if (dirtyRef.current && !(await flushPendingSave())) return;
      if (cancelled) return;
      setWorkspaceId(changesRequest.workspaceId);
      setFolderIndex(0);
      resetOpenFile();
      setWorkbenchView("changes");
    })();
    return () => { cancelled = true; };
  }, [changesRequest?.requestId]);

  async function selectWorkspace(nextId: string) {
    if (nextId === workspaceId) return;
    if (!(await flushPendingSave())) return;
    setWorkspaceId(nextId);
    setFolderIndex(0);
    resetOpenFile();
  }

  async function openEntry(entry: WorkspaceFileEntry) {
    if (activeFile?.relativePath === entry.relativePath && activeFile.kind === entry.kind) return;
    if (entry.kind === "directory") return;
    if (activeFile && dirtyRef.current && !(await flushPendingSave())) return;
    const id = ++fileRequestId.current;
    setExternalFilePath(null);
    setActiveFile(entry);
    activeFileLocationRef.current = { workspaceId, folderPath: selectedFolder, filePath: entry.relativePath };
    setPreview(null);
    setNotebookSourceMode(false);
    contentRef.current = "";
    savedContentRef.current = "";
    setContent("");
    setZoomPercent(DEFAULT_ZOOM_PERCENT);
    setModifiedAt(entry.modifiedAt);
    modifiedAtRef.current = entry.modifiedAt;
    revisionRef.current = "";
    dirtyRef.current = false;
    setDirty(false);
    setSaving(false);
    setFileError("");
    setExternalChange(false);
    setOpening(true);
    try {
      if (entry.kind === "text") {
        const result = await window.core.readWorkspaceTextFile(workspaceId, folderIndex, entry.relativePath);
        if (fileRequestId.current !== id) return;
        contentRef.current = result.content;
        savedContentRef.current = result.content;
        revisionRef.current = result.revision;
        modifiedAtRef.current = result.modifiedAt;
        setContent(result.content);
        setModifiedAt(result.modifiedAt);
        setRevision((value) => value + 1);
      } else if (entry.kind === "preview") {
        const result = await window.core.previewWorkspaceFile(workspaceId, folderIndex, entry.relativePath);
        if (fileRequestId.current !== id) return;
        setPreview(result);
      }
    } catch (error) {
      if (fileRequestId.current === id) setFileError(error instanceof Error ? error.message : String(error));
    } finally {
      if (fileRequestId.current === id) setOpening(false);
    }
  }
  openEntryRef.current = openEntry;

  async function reloadActiveFileFromDisk(): Promise<void> {
    if (!activeFile) return;
    const id = ++fileRequestId.current;
    setOpening(true);
    setFileError("");
    try {
      if (activeFile.kind === "text" || (isNotebookFile && notebookSourceMode)) {
        const result = await window.core.readWorkspaceTextFile(workspaceId, folderIndex, activeFile.relativePath);
        if (fileRequestId.current !== id) return;
        contentRef.current = result.content;
        savedContentRef.current = result.content;
        revisionRef.current = result.revision;
        modifiedAtRef.current = result.modifiedAt;
        setContent(result.content);
        setModifiedAt(result.modifiedAt);
        setRevision((value) => value + 1);
        dirtyRef.current = false;
        setDirty(false);
      } else {
        const result = await window.core.previewWorkspaceFile(workspaceId, folderIndex, activeFile.relativePath);
        if (fileRequestId.current !== id) return;
        setPreview(result);
        setModifiedAt(result.modifiedAt);
        modifiedAtRef.current = result.modifiedAt;
      }
      setExternalChange(false);
    } catch (error) {
      if (fileRequestId.current === id) setFileError(error instanceof Error ? error.message : String(error));
    } finally {
      if (fileRequestId.current === id) setOpening(false);
    }
  }

  async function handleWorkspaceFileChange(change: WorkspaceFileChange): Promise<void> {
    if (change.workspaceId !== workspaceId || change.folderIndex !== folderIndex) return;
    const normalizedChangedPath = change.relativePath.replace(/\\/g, "/");
    const isFolderResync = !normalizedChangedPath && change.kind === "change";
    const parentPath = parentRelativePath(normalizedChangedPath);
    if (parentPath === "" || expandedDirectories.has(parentPath)) void loadDirectory(parentPath);
    if (change.kind === "unlinkDir") {
      setExpandedDirectories((current) => new Set([...current].filter((directory) => directory !== normalizedChangedPath && !directory.startsWith(`${normalizedChangedPath}/`))));
      setChildEntries((current) => Object.fromEntries(Object.entries(current).filter(([directory]) => directory !== normalizedChangedPath && !directory.startsWith(`${normalizedChangedPath}/`))));
    }

    const currentFile = activeFile;
    const location = activeFileLocationRef.current;
    if (!currentFile || !location || location.workspaceId !== workspaceId || folderKey(location.folderPath) !== folderKey(selectedFolder)) return;
    const currentFilePath = relativePathKey(currentFile.relativePath, selectedFolder);
    const changedPath = relativePathKey(normalizedChangedPath, selectedFolder);
    const activeFileRemovedWithDirectory = change.kind === "unlinkDir" && currentFilePath.startsWith(`${changedPath}/`);
    if (!isFolderResync && currentFilePath !== changedPath && !activeFileRemovedWithDirectory) return;
    if (change.kind === "unlink" || change.kind === "unlinkDir") {
      if (dirtyRef.current) {
        setExternalChange(true);
        setFileError(t("workbenchExternalRemoved"));
      } else {
        setFileError(t("workbenchFileRemoved"));
      }
      return;
    }
    if (dirtyRef.current && change.modifiedAt !== modifiedAtRef.current) {
      setExternalChange(true);
      setFileError(t("workbenchExternalChange"));
      return;
    }

    const id = fileRequestId.current;
    try {
      if (currentFile.kind === "text" || (isNotebookFile && notebookSourceMode)) {
        const result = await window.core.readWorkspaceTextFile(workspaceId, folderIndex, currentFile.relativePath);
        if (fileRequestId.current !== id) return;
        modifiedAtRef.current = result.modifiedAt;
        setModifiedAt(result.modifiedAt);
        if (result.revision === revisionRef.current) return;
        if (dirtyRef.current) {
          setExternalChange(true);
          setFileError(t("workbenchExternalChange"));
          return;
        }
        contentRef.current = result.content;
        savedContentRef.current = result.content;
        revisionRef.current = result.revision;
        setContent(result.content);
        setRevision((value) => value + 1);
      } else if (currentFile.kind === "preview") {
        const result = await window.core.previewWorkspaceFile(workspaceId, folderIndex, currentFile.relativePath);
        if (fileRequestId.current !== id) return;
        setPreview(result);
        modifiedAtRef.current = result.modifiedAt;
        setModifiedAt(result.modifiedAt);
      }
      setExternalChange(false);
    } catch (error) {
      if (fileRequestId.current === id) setFileError(error instanceof Error ? error.message : String(error));
    }
  }
  workspaceChangeHandlerRef.current = handleWorkspaceFileChange;

  useEffect(() => {
    if (!workspaceId || !folders.length) return;
    let disposed = false;
    const subscriptionId = `${workspaceWatchId}:${++watchSequence.current}`;
    const activeSubscriptionId = subscriptionId;
    const stopListening = window.core.onCoreEvent((event) => {
      if (event.type === "workspace_file_changed" && event.subscriptionId === activeSubscriptionId) {
        void workspaceChangeHandlerRef.current(event.change);
      }
    });
    void window.core.startWorkspaceWatch(workspaceId, subscriptionId, workspaceWatchTargets).then(() => {
      if (disposed) void window.core.stopWorkspaceWatch(subscriptionId).catch(() => undefined);
    }).catch((error: unknown) => {
      if (!disposed) setLoadError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      disposed = true;
      stopListening();
      void window.core.stopWorkspaceWatch(subscriptionId).catch(() => undefined);
    };
  }, [workspaceId, folderWatchSignature, workspaceWatchTargetSignature, workspaceWatchId]);

  useEffect(() => {
    let cancelled = false;
    const processRequest = async () => {
      if (!openRequest || processedOpenRequest.current === openRequest.requestId) return;
      if (dirtyRef.current && !(await flushPendingSave())) return;
      if (cancelled) return;
      setWorkbenchView("files");
      if (workspaceId !== openRequest.workspaceId) {
        setWorkspaceId(openRequest.workspaceId);
        setFolderIndex(openRequest.folderIndex);
        resetOpenFile();
        return;
      }
      if (folderIndex !== openRequest.folderIndex) {
        setFolderIndex(openRequest.folderIndex);
        resetOpenFile();
        return;
      }
      const normalizedPath = openRequest.relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
      try {
        const pathParts = normalizedPath.split("/").filter(Boolean);
        if (pathParts.length === 0 || pathParts.some((part) => part === "." || part === "..")) {
          throw new Error(t("workbenchFileNotFound"));
        }
        const rootEntries = await window.core.listWorkspaceDirectory(workspaceId, folderIndex, "");
        if (cancelled) return;
        setEntries(rootEntries);
        const ancestors: string[] = [];
        const loadedChildren: Record<string, WorkspaceFileEntry[]> = {};
        let parentEntries = rootEntries;
        let parentPath = "";
        const pathKey = (value: string) => relativePathKey(value, selectedFolder);
        for (const segment of pathParts.slice(0, -1)) {
          parentPath = parentPath ? `${parentPath}/${segment}` : segment;
          const directory = parentEntries.find((candidate) => candidate.kind === "directory" && pathKey(candidate.relativePath) === pathKey(parentPath));
          if (!directory) throw new Error(t("workbenchFileNotFound"));
          ancestors.push(parentPath);
          const children = await window.core.listWorkspaceDirectory(workspaceId, folderIndex, parentPath);
          if (cancelled) return;
          loadedChildren[parentPath] = children;
          parentEntries = children;
        }
        setExpandedDirectories(new Set(ancestors));
        setChildEntries(loadedChildren);
        const entry = parentEntries.find((candidate) => pathKey(candidate.relativePath) === pathKey(normalizedPath));
        if (!entry) {
          setFileError(t("workbenchFileNotFound"));
          processedOpenRequest.current = openRequest.requestId;
          return;
        }
        await openEntryRef.current(entry);
        if (!cancelled) processedOpenRequest.current = openRequest.requestId;
      } catch (error) {
        if (!cancelled) {
          processedOpenRequest.current = openRequest.requestId;
          setFileError(error instanceof Error ? error.message : String(error));
        }
      }
    };
    void processRequest();
    return () => { cancelled = true; };
  }, [openRequest, workspaceId, folderIndex, selectedFolder, t]);

  useEffect(() => {
    let cancelled = false;
    const processExternalRequest = async () => {
      if (!externalOpenRequest || processedOpenRequest.current === externalOpenRequest.requestId) return;
      if (dirtyRef.current && !(await flushPendingSave())) return;
      if (cancelled) return;
      setWorkbenchView("files");
      resetOpenFile();
      setOpening(true);
      try {
        const opened = await window.core.openExternalWorkspaceFile(externalOpenRequest.path);
        if (cancelled) return;
        setExternalFilePath(opened.path);
        setActiveFile(opened.entry);
        setContent(opened.content ?? "");
        contentRef.current = opened.content ?? "";
        savedContentRef.current = opened.content ?? "";
        setPreview(opened.preview ?? null);
        setModifiedAt(opened.entry.modifiedAt);
        modifiedAtRef.current = opened.entry.modifiedAt;
        setRevision((value) => value + 1);
        setFileError(opened.entry.kind === "unsupported" ? t("workbenchUnsupported") : "");
        processedOpenRequest.current = externalOpenRequest.requestId;
      } catch (error) {
        if (!cancelled) {
          setFileError(error instanceof Error ? error.message : String(error));
          processedOpenRequest.current = externalOpenRequest.requestId;
        }
      } finally {
        if (!cancelled) setOpening(false);
      }
    };
    void processExternalRequest();
    return () => { cancelled = true; };
  }, [externalOpenRequest?.requestId, t]);

  useEffect(() => {
    if (!activeFile) return;
    const frame = requestAnimationFrame(() => {
      const list = fileListRef.current;
      const row = activeFileRowRef.current;
      if (!list) return;
      if (!row) {
        const index = treeRows.findIndex(({ entry }) => entry.relativePath === activeFile.relativePath);
        if (index >= 0) {
          list.scrollTop = WORKSPACE_TREE_TOP_OFFSET + index * WORKSPACE_TREE_ROW_HEIGHT;
          setFileListScrollTop(list.scrollTop);
        }
        return;
      }
      const listBounds = list.getBoundingClientRect();
      const rowBounds = row.getBoundingClientRect();
      if (rowBounds.top < listBounds.top) list.scrollTop -= listBounds.top - rowBounds.top;
      else if (rowBounds.bottom > listBounds.bottom) list.scrollTop += rowBounds.bottom - listBounds.bottom;
    });
    return () => cancelAnimationFrame(frame);
  }, [activeFile?.relativePath, workspaceId, folderIndex, treeRows]);

  const save = useCallback(async (overwriteExternal = false) => {
    if (saveInFlightRef.current) {
      await saveInFlightRef.current;
      return;
    }
    if (!activeFile || !canSaveActiveFile || !dirtyRef.current) return;
    if (externalChange && !overwriteExternal) return;
    const currentFileRequestId = fileRequestId.current;
    const target = saveTargetRef.current;
    if (!target) return;
    const targetWorkspaceId = target.workspaceId;
    const targetWorkspace = workspaces.find((item) => item.id === targetWorkspaceId);
    const targetFolderIndex = targetWorkspace ? rootReferences(targetWorkspace).findIndex((folder) => folderKey(folder) === folderKey(target.folderPath)) : -1;
    const targetFilePath = target.filePath;
    if (targetFolderIndex < 0) {
      setFileError(t("workbenchFolderUnavailable"));
      return;
    }
    const run = async () => {
      setSaving(true);
      setFileError("");
      try {
        while (dirtyRef.current && fileRequestId.current === currentFileRequestId) {
          const targetContent = contentRef.current;
          const result = await window.core.writeWorkspaceTextFile(targetWorkspaceId, targetFolderIndex, targetFilePath, targetContent, revisionRef.current || undefined, overwriteExternal);
          if (fileRequestId.current !== currentFileRequestId) return;
          revisionRef.current = result.revision;
          modifiedAtRef.current = result.modifiedAt;
          setModifiedAt(result.modifiedAt);
          savedContentRef.current = targetContent;
          const stillDirty = contentRef.current !== targetContent;
          dirtyRef.current = stillDirty;
          setDirty(stillDirty);
          setExternalChange(false);
        }
        if (fileRequestId.current === currentFileRequestId) void refresh();
      } catch (error) {
        if (fileRequestId.current === currentFileRequestId) {
          const message = error instanceof Error ? error.message : String(error);
          setFileError(message);
          if (/changed outside VibeStudio/i.test(message)) setExternalChange(true);
        }
      } finally {
        if (fileRequestId.current === currentFileRequestId) setSaving(false);
      }
    };
    const pending = run();
    saveInFlightRef.current = pending;
    try {
      await pending;
    } finally {
      if (saveInFlightRef.current === pending) saveInFlightRef.current = null;
    }
  }, [activeFile, canSaveActiveFile, workspaces, refresh, t, externalChange]);
  saveRef.current = save;

  useEffect(() => {
    if (!dirty || !canSaveActiveFile || externalChange) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      void saveRef.current();
    }, 450);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    };
  }, [content, dirty, canSaveActiveFile, externalChange]);

  useEffect(() => () => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    const target = saveTargetRef.current;
    if (!dirtyRef.current || !target) return;
    void (async () => {
      await saveInFlightRef.current?.catch(() => undefined);
      if (!dirtyRef.current) return;
      const latestTarget = saveTargetRef.current ?? target;
      const folderIndex = workspacesRef.current.find((item) => item.id === latestTarget.workspaceId) ? rootReferences(workspacesRef.current.find((item) => item.id === latestTarget.workspaceId)!).findIndex((folder) => folderKey(folder) === folderKey(latestTarget.folderPath)) : -1;
      if (folderIndex < 0) return;
      await window.core.writeWorkspaceTextFile(latestTarget.workspaceId, folderIndex, latestTarget.filePath, contentRef.current, revisionRef.current || undefined);
    })().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onSaveShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s" || !canSaveActiveFile) return;
      event.preventDefault();
      void save();
    };
    window.addEventListener("keydown", onSaveShortcut);
    return () => window.removeEventListener("keydown", onSaveShortcut);
  }, [canSaveActiveFile, save]);

  async function toggleNotebookSource() {
    if (!activeFile || activeFile.kind !== "preview" || !isNotebookFile) return;
    if (notebookSourceMode && dirtyRef.current && !(await flushPendingSave())) return;
    const id = ++fileRequestId.current;
    setOpening(true);
    setFileError("");
    try {
      if (notebookSourceMode) {
        const result = await window.core.previewWorkspaceFile(workspaceId, folderIndex, activeFile.relativePath);
        if (fileRequestId.current !== id) return;
        setPreview(result);
        modifiedAtRef.current = result.modifiedAt;
        contentRef.current = "";
        savedContentRef.current = "";
        revisionRef.current = "";
        setContent("");
        dirtyRef.current = false;
        setDirty(false);
        setNotebookSourceMode(false);
        setModifiedAt(result.modifiedAt);
      } else {
        const result = await window.core.readWorkspaceTextFile(workspaceId, folderIndex, activeFile.relativePath);
        if (fileRequestId.current !== id) return;
        contentRef.current = result.content;
        savedContentRef.current = result.content;
        revisionRef.current = result.revision;
        modifiedAtRef.current = result.modifiedAt;
        setContent(result.content);
        setModifiedAt(result.modifiedAt);
        setRevision((value) => value + 1);
        dirtyRef.current = false;
        setDirty(false);
        setNotebookSourceMode(true);
      }
    } catch (error) {
      if (fileRequestId.current === id) setFileError(error instanceof Error ? error.message : String(error));
    } finally {
      if (fileRequestId.current === id) setOpening(false);
    }
  }

  async function selectFolder(nextIndex: number) {
    if (nextIndex === folderIndex) return;
    if (!(await flushPendingSave())) return;
    setFolderIndex(nextIndex);
    resetOpenFile();
  }

  async function closeOpenFile() {
    if (dirtyRef.current && !(await flushPendingSave())) return;
    resetOpenFile();
  }

  function changeZoom(delta: number) {
    setZoomPercent((current) => Math.max(MIN_ZOOM_PERCENT, Math.min(MAX_ZOOM_PERCENT, current + delta)));
  }

  async function createFile(event: FormEvent) {
    event.preventDefault();
    if (!workspaceId || !selectedFolder || !newFileName.trim()) return;
    setFileError("");
    try {
      const created = await window.core.createWorkspaceTextFile(workspaceId, folderIndex, createDirectory, newFileName.trim());
      setCreateOpen(false);
      setNewFileName("");
      await refresh();
      await openEntry(created);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : String(error));
    }
  }

  async function openInSystem() {
    if (!activeFile) return;
    try {
      const location = activeFileLocationRef.current;
      const targetFolderIndex = location
        ? (workspaces.find((item) => item.id === location.workspaceId) ? rootReferences(workspaces.find((item) => item.id === location.workspaceId)!).findIndex((folder) => folderKey(folder) === folderKey(location.folderPath)) : -1)
        : -1;
      if (!location || targetFolderIndex < 0) throw new Error(t("workbenchFolderUnavailable"));
      await window.core.openWorkspaceFile(location.workspaceId, targetFolderIndex, activeFile.relativePath);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : String(error));
    }
  }

  return <section className="workspace-workbench" aria-label={t("fileWorkbench")}>
    <header className="workspace-workbench-toolbar">
      <div className="workspace-view-switch" role="tablist" aria-label={t("fileWorkbench")}>
        <button type="button" role="tab" aria-selected={workbenchView === "files"} className={workbenchView === "files" ? "is-active" : ""} onClick={() => setWorkbenchView("files")}><FileCode2 size={13} />{t("fileWorkbench")}</button>
        <button type="button" role="tab" aria-selected={workbenchView === "changes"} className={workbenchView === "changes" ? "is-active" : ""} onClick={() => setWorkbenchView("changes")}><Folder size={13} />{t("turnChangesTitle")}</button>
      </div>
      {workbenchView === "files" && <>
      <WorkspacePicker
        label={t("workbenchSelectWorkspace")}
        value={workspaceId}
        options={workspaces.map((item) => ({ value: item.id, label: item.name }))}
        onSelect={(value) => void selectWorkspace(value)}
      />
      <WorkspacePicker
        label={t("workbenchSelectFolder")}
        value={String(folderIndex)}
        options={associations.map((association, index) => {
          const display = rootDisplay(association, remoteConnections);
          const connection = association.kind === "remote" ? remoteConnections.find((item) => item.id === association.connectionId) : undefined;
          return { value: String(index), label: association.kind === "remote" ? `${folderLabel(association.path)} · ${connection?.name ?? association.connectionId.slice(0, 8)}` : folderLabel(association.path), title: display };
        })}
        disabled={!folders.length}
        onSelect={(value) => void selectFolder(Number(value))}
      />
      <span className="workspace-toolbar-spacer" />
      <button type="button" title={t("workbenchCreateFile")} aria-label={t("workbenchCreateFile")} disabled={!selectedFolder} onClick={() => setCreateOpen((open) => !open)}><Plus size={14} /></button>
      <button type="button" title={t("workbenchRefresh")} aria-label={t("workbenchRefresh")} onClick={() => void refresh()}><RefreshCw size={13} className={loading ? "spin" : ""} /></button>
      </>}
    </header>
    {workbenchView === "changes" ? <TurnChangesPanel key={changesRequest?.requestId ?? "changes"}
      changedFiles={changesRequest?.files ?? []}
      initialSelectedKey={changesRequest?.selectedKey}
    /> : <>
    {createOpen && <form className="workspace-create-file" onSubmit={(event) => void createFile(event)}>
      <input autoFocus value={newFileName} placeholder={t("workbenchNamePlaceholder")} aria-label={t("workbenchNamePlaceholder")} onChange={(event) => setNewFileName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setCreateOpen(false); }} />
      <button type="submit" disabled={!newFileName.trim()}>{t("workbenchCreate")}</button>
      <button type="button" title={t("workbenchCancel")} aria-label={t("workbenchCancel")} onClick={() => setCreateOpen(false)}><X size={13} /></button>
    </form>}
    <div className="workspace-workbench-body">
      <aside className="workspace-explorer">
        <div className="workspace-explorer-title"><span>{t("workbenchExplorer")}</span><small title={selectedFolderDisplay}>{selectedAssociation ? folderLabel(selectedAssociation.path) : ""}</small></div>
        <div className="workspace-file-list" ref={fileListRef} onScroll={(event) => setFileListScrollTop(event.currentTarget.scrollTop)}>
          {loading && !entries.length && <div className="workspace-empty"><LoaderCircle size={15} className="spin" />{t("workbenchLoading")}</div>}
          {loadError && <div className="workspace-error">{loadError}</div>}
          {!loading && !loadError && !selectedFolder && <div className="workspace-empty">{t("workbenchNoFolders")}</div>}
          {!loading && !loadError && selectedFolder && !entries.length && <div className="workspace-empty">{t("workbenchNoFiles")}</div>}
          {selectedFolder && !loadError && <button type="button" className={`workspace-root-row${createDirectory === "" ? " is-target" : ""}`} title={selectedFolderDisplay} onClick={() => setCreateDirectory("")} onContextMenu={(event) => showFileContextMenu(event, "", true)}>
            <FolderOpen size={13} /><span className="workspace-root-label">{selectedFolder ? folderLabel(selectedAssociation?.path ?? selectedFolder) : ""}</span>
          </button>}
          {visibleTreeStart > 0 && <div className="workspace-tree-spacer" aria-hidden="true" style={{ height: visibleTreeStart * WORKSPACE_TREE_ROW_HEIGHT }} />}
          {visibleTreeRows.map(({ entry, depth }, visibleIndex) => <button
              type="button"
              className={`workspace-file-row${activeFile?.relativePath === entry.relativePath ? " is-active" : ""}${entry.kind === "directory" && createDirectory === entry.relativePath ? " is-target" : ""}`}
              key={entry.relativePath}
              ref={activeFile?.relativePath === entry.relativePath && entry.kind !== "directory" ? activeFileRowRef : undefined}
              style={{ paddingLeft: `${5 + depth * 13}px`, height: WORKSPACE_TREE_ROW_HEIGHT }}
              onClick={() => entry.kind === "directory" ? toggleDirectory(entry) : void openEntry(entry)}
              title={directoryErrors[entry.relativePath] ?? entry.relativePath}
              aria-expanded={entry.kind === "directory" ? expandedDirectories.has(entry.relativePath) : undefined}
              aria-posinset={visibleTreeStart + visibleIndex + 1}
              aria-setsize={treeRows.length}
              onContextMenu={(event) => showFileContextMenu(event, entry.relativePath, entry.kind === "directory")}
            >
              {entry.kind === "directory"
                ? loadingDirectories.has(entry.relativePath)
                  ? <LoaderCircle size={12} className="workspace-tree-chevron spin" />
                  : expandedDirectories.has(entry.relativePath)
                    ? <ChevronDown size={12} className="workspace-tree-chevron" />
                    : <ChevronRight size={12} className="workspace-tree-chevron" />
                : <span className="workspace-tree-indent" />}
              {entry.kind === "directory" ? expandedDirectories.has(entry.relativePath) ? <FolderOpen size={13} /> : <Folder size={13} /> : <FileTypeIcon fileName={entry.name} />}
              <span className="workspace-file-label">{entry.name}</span>
              {directoryErrors[entry.relativePath] && <span className="workspace-tree-inline-error" title={directoryErrors[entry.relativePath]}>!</span>}
              {entry.kind === "directory" && expandedDirectories.has(entry.relativePath) && !loadingDirectories.has(entry.relativePath) && !directoryErrors[entry.relativePath] && childEntries[entry.relativePath]?.length === 0 && <small className="workspace-tree-empty-note">{t("workbenchNoFiles")}</small>}
              {entry.kind !== "directory" && <small>{entry.size ? formatBytes(entry.size) : ""}</small>}
            </button>)}
          {visibleTreeEnd < treeRows.length && <div className="workspace-tree-spacer" aria-hidden="true" style={{ height: (treeRows.length - visibleTreeEnd) * WORKSPACE_TREE_ROW_HEIGHT }} />}
        </div>
        <footer>{t("workbenchFileCount", { count: treeRows.length })}</footer>
      </aside>
      <main className="workspace-file-pane">
        {activeFile && <header className="workspace-open-file-heading">
          <FileTypeIcon fileName={activeFile.name} />
          <span className="workspace-open-file-name" title={currentAbsoluteFilePath}>{activeFile.name}{dirty ? " •" : ""}</span>
          <small>{externalChange ? t("workbenchExternalChangeShort") : saving ? t("workbenchSaving") : dirty ? t("workbenchUnsaved") : modifiedAt ? new Date(modifiedAt).toLocaleString() : ""}</small>
          <span className="workspace-toolbar-spacer" />
          {canZoomActiveFile && <div className="workspace-zoom-controls">
            <button type="button" disabled={zoomPercent <= MIN_ZOOM_PERCENT} title={t("workbenchZoomOut")} aria-label={t("workbenchZoomOut")} onClick={() => changeZoom(-10)}><Minus size={13} /></button>
            <button type="button" className="workspace-zoom-value" title={t("workbenchZoomReset")} aria-label={t("workbenchZoomReset")} onClick={() => setZoomPercent(DEFAULT_ZOOM_PERCENT)}>{zoomPercent}%</button>
            <button type="button" disabled={zoomPercent >= MAX_ZOOM_PERCENT} title={t("workbenchZoomIn")} aria-label={t("workbenchZoomIn")} onClick={() => changeZoom(10)}><Plus size={13} /></button>
          </div>}
          {isNotebookFile && !externalFilePath && <button type="button" className="workspace-notebook-mode-toggle" disabled={opening} title={t(notebookSourceMode ? "workbenchNotebookPreview" : "workbenchNotebookEdit")} aria-label={t(notebookSourceMode ? "workbenchNotebookPreview" : "workbenchNotebookEdit")} onClick={() => void toggleNotebookSource()}>{notebookSourceMode ? <Eye size={13} /> : <Pencil size={13} />}<span>{t(notebookSourceMode ? "workbenchNotebookPreview" : "workbenchNotebookEdit")}</span></button>}
          {externalChange && <button type="button" disabled={opening || saving} title={t("workbenchReloadExternal")} aria-label={t("workbenchReloadExternal")} onClick={() => setConfirmRequest({ title: t("workbenchReloadExternalTitle"), message: t("workbenchReloadExternalConfirm"), confirmLabel: t("workbenchReloadExternal"), destructive: true, onConfirm: reloadActiveFileFromDisk })}><RefreshCw size={13} /></button>}
          {canSaveActiveFile && <button type="button" disabled={!dirty || saving} title={externalChange ? t("workbenchOverwriteExternal") : t("workbenchSaveShortcut")} aria-label={externalChange ? t("workbenchOverwriteExternal") : t("workbenchSaveShortcut")} onClick={() => void save(externalChange)}>{saving ? <LoaderCircle size={13} className="spin" /> : <Save size={13} />}</button>}
          {activeFile.kind !== "text" && !notebookSourceMode && !externalFilePath && activeFileAssociation?.kind !== "remote" && <button type="button" title={t("workbenchOpenSystem")} aria-label={t("workbenchOpenSystem")} onClick={() => void openInSystem()}><ExternalLink size={13} /></button>}
          <button type="button" title={t("workbenchCloseFile")} aria-label={t("workbenchCloseFile")} onClick={() => void closeOpenFile()}><X size={13} /></button>
        </header>}
        <div className="workspace-file-content">
          {!activeFile && <div className="workspace-empty-main"><FileCode2 size={26} /><p>{t("workbenchChooseFile")}</p></div>}
          {opening && <div className="workspace-opening"><LoaderCircle size={17} className="spin" />{activeFile?.kind === "text" ? t("workbenchTextLoading") : t("workbenchDocumentLoading")}</div>}
          {fileError && !opening && <div className="workspace-file-error">{fileError}</div>}
          {activeFile?.kind === "text" && !isMarkdownFile && !opening && <CodeEditorSurface key={`${workspaceId}-${folderIndex}-${activeFile.relativePath}-${externalFilePath ?? "workspace"}-${revision}`} fileName={activeFile.name} content={content} revision={revision} zoomPercent={zoomPercent} onChange={updateContent} readOnly={Boolean(externalFilePath)} />}
          {activeFile?.kind === "text" && isMarkdownFile && !opening && <Suspense fallback={<div className="workspace-opening"><LoaderCircle size={17} className="spin" />{t("workbenchTextLoading")}</div>}><MarkdownEditorSurface key={`${workspaceId}-${folderIndex}-${activeFile.relativePath}-${revision}`} fileName={activeFile.name} workspaceId={workspaceId} folderIndex={folderIndex} relativePath={activeFile.relativePath} content={content} revision={revision} zoomPercent={zoomPercent} language={language} t={t} onError={setFileError} onChange={updateContent} /></Suspense>}
          {activeFile?.kind === "preview" && isNotebookFile && notebookSourceMode && preview?.kind === "notebook" && !opening && <Suspense fallback={<div className="workspace-opening"><LoaderCircle size={17} className="spin" />{t("workbenchTextLoading")}</div>}><NotebookEditorSurface key={`${workspaceId}-${folderIndex}-${activeFile.relativePath}-${revision}`} fileName={activeFile.name} content={content} revision={revision} zoomPercent={zoomPercent} preview={preview.notebook} t={t} onChange={updateContent} /></Suspense>}
          {activeFile?.kind === "preview" && preview && !notebookSourceMode && !opening && <PreviewSurface preview={preview} zoomPercent={zoomPercent} onZoomPercentChange={setZoomPercent} />}
          {activeFile?.kind === "unsupported" && !opening && <div className="workspace-unsupported"><File size={26} /><p>{t("workbenchUnsupported")}</p>{!externalFilePath && activeFileAssociation?.kind !== "remote" && <button type="button" onClick={() => void openInSystem()}>{t("workbenchOpenSystem")}</button>}</div>}
        </div>
        <footer className="workspace-file-status">
          <span className="workspace-current-file-path" title={currentAbsoluteFilePath}>{currentAbsoluteFilePath}</span>
          {canSaveActiveFile && <span role="status" aria-live="polite">{externalChange ? t("workbenchExternalChange") : saving ? t("workbenchSaving") : dirty ? t("workbenchUnsaved") : t("workbenchSaved")}</span>}
        </footer>
      </main>
    </div>
    </>}
    {fileContextMenu && createPortal(<div className="workspace-file-context-menu" role="menu" style={{ left: fileContextMenu.x, top: fileContextMenu.y }}>
      <button type="button" role="menuitem" disabled={fileContextMenu.isRemote} onClick={() => void runFileContextAction("explorer")}><FolderOpen size={14} />{t("workbenchOpenInExplorer")}</button>
      {!fileContextMenu.isDirectory && <button type="button" role="menuitem" disabled={fileContextMenu.isRemote} onClick={() => void runFileContextAction("saveAs")}><Save size={14} />{t("workbenchSaveAs")}</button>}
      <button type="button" role="menuitem" onClick={() => void runFileContextAction("copyPath")}><Copy size={14} />{t("workbenchCopyPath")}</button>
      {fileContextMenu.isDirectory ? <>
        <button type="button" role="menuitem" onClick={() => void runFileContextAction("relativePath")}><Link2 size={14} />{t("workbenchAddRelativePathToChat")}</button>
        <button type="button" role="menuitem" onClick={() => void runFileContextAction("absolutePath")}><Link2 size={14} />{t("workbenchAddAbsolutePathToChat")}</button>
      </> : <button type="button" role="menuitem" onClick={() => void runFileContextAction("addToChat")}><Paperclip size={14} />{t("workbenchAddToChat")}</button>}
    </div>, document.body)}
    <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} onConfirm={(request) => { setConfirmRequest(null); void request.onConfirm(); }} />
  </section>;
}
