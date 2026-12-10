import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, ChevronUp, FileText, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import type { WorkspaceNotebookDocument, WorkspaceNotebookKernel } from "@shared/contracts/workspace";
import { CodeEditorSurface } from "./CodeEditorSurface";
import { NotebookMarkdown, NotebookOutput } from "./WorkspaceFilePreview";

type JsonObject = Record<string, unknown>;
interface EditableCell {
  key: string;
  data: JsonObject;
  kind: "code" | "markdown" | "raw";
  source: string;
  originalIndex: number;
}
interface NotebookState { root: JsonObject; cells: EditableCell[]; }

interface Props {
  fileName: string;
  content: string;
  revision: number;
  zoomPercent: number;
  preview: WorkspaceNotebookDocument;
  onChange: (content: string) => void;
  t: (key: string) => string;
}

function objectValue(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function cellSource(value: unknown): string {
  return typeof value === "string" ? value : Array.isArray(value) ? value.filter((part): part is string => typeof part === "string").join("") : "";
}

function parseNotebook(content: string): NotebookState {
  const parsed: unknown = JSON.parse(content);
  const root = objectValue(parsed);
  if (!Array.isArray(root.cells)) throw new Error("Notebook JSON must contain a cells array.");
  const cells = root.cells.map((value, index): EditableCell => {
    const data = objectValue(value);
    const type = data.cell_type;
    const kind = type === "code" || type === "markdown" ? type : "raw";
    const id = typeof data.id === "string" ? data.id : `cell-${index}`;
    return { key: `${id}-${index}`, data, kind, source: cellSource(data.source), originalIndex: index };
  });
  return { root, cells };
}

function jsonForNotebook(root: JsonObject, cells: EditableCell[]): string {
  return JSON.stringify({ ...root, cells: cells.map(({ data, source }) => ({ ...data, source })) }, null, 2);
}

function newCell(kind: "code" | "markdown"): EditableCell {
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 8);
  const data: JsonObject = kind === "code"
    ? { cell_type: "code", execution_count: null, id, metadata: {}, outputs: [], source: "" }
    : { cell_type: "markdown", id, metadata: {}, source: "" };
  return { key: `${id}-${Date.now()}`, data, kind, source: "", originalIndex: -1 };
}

function languageFileName(fileName: string, language: string): string {
  const extension: Record<string, string> = { python: "py", javascript: "js", typescript: "ts", julia: "jl", csharp: "cs", "c++": "cpp", shell: "sh" };
  const suffix = extension[language.toLowerCase()] ?? language.toLowerCase();
  return fileName.replace(/\.ipynb$/i, `.${/^[A-Za-z0-9_+-]{1,20}$/.test(suffix) ? suffix : "txt"}`);
}

interface CellProps {
  fileName: string;
  revision: number;
  cell: EditableCell;
  index: number;
  total: number;
  editing: boolean;
  rendered?: WorkspaceNotebookDocument["cells"][number];
  language: string;
  t: (key: string) => string;
  onMove: (index: number, delta: -1 | 1) => void;
  onEdit: (key: string) => void;
  onDelete: (index: number) => void;
  onAdd: (kind: "code" | "markdown", afterIndex: number) => void;
  onSourceChange: (key: string, source: string) => void;
}

const NotebookCellView = memo(function NotebookCellView({ fileName, revision, cell, index, total, editing, rendered, language, t, onMove, onEdit, onDelete, onAdd, onSourceChange }: CellProps) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addCell = (kind: "code" | "markdown") => {
    setAddMenuOpen(false);
    onAdd(kind, index);
  };
  return <article className={`workspace-notebook-cell${editing ? " is-editing" : ""}`}>
    <header className="workspace-notebook-cell-header">
      <span>{cell.kind === "markdown" ? t("workbenchNotebookMarkdownCell") : cell.kind === "code" ? t("workbenchNotebookCodeCell") : t("workbenchNotebookRawCell")}</span>
      <div className="workspace-notebook-cell-actions">
        <button type="button" disabled={index === 0} title={t("workbenchNotebookMoveUp")} aria-label={t("workbenchNotebookMoveUp")} onClick={() => onMove(index, -1)}><ChevronUp size={13} /></button>
        <button type="button" disabled={index === total - 1} title={t("workbenchNotebookMoveDown")} aria-label={t("workbenchNotebookMoveDown")} onClick={() => onMove(index, 1)}><ChevronDown size={13} /></button>
        <button type="button" className="workspace-notebook-cell-edit" title={editing ? t("workbenchNotebookDoneEditing") : t("workbenchNotebookEditCell")} aria-label={editing ? t("workbenchNotebookDoneEditing") : t("workbenchNotebookEditCell")} onClick={() => onEdit(cell.key)}>{editing ? <X size={13} /> : <Pencil size={13} />}{editing ? t("workbenchNotebookDoneEditing") : t("workbenchNotebookEditCell")}</button>
        <button type="button" title={t("workbenchNotebookDeleteCell")} aria-label={t("workbenchNotebookDeleteCell")} onClick={() => onDelete(index)}><Trash2 size={13} /></button>
      </div>
    </header>
    {editing && cell.kind === "code" && <CodeEditorSurface key={`${fileName}-${cell.key}-${revision}`} fileName={`${fileName} · ${index + 1}`} languageFileName={languageFileName(fileName, language || "python")} content={cell.source} revision={revision} zoomPercent={100} onChange={(source) => onSourceChange(cell.key, source)} />}
    {editing && cell.kind !== "code" && <textarea className="workspace-notebook-cell-input" rows={Math.max(4, Math.min(16, cell.source.split("\n").length + 1))} aria-label={cell.kind === "markdown" ? t("workbenchNotebookMarkdownCell") : t("workbenchNotebookRawCell")} value={cell.source} onChange={(event) => onSourceChange(cell.key, event.target.value)} />}
    {!editing && (cell.kind === "markdown" ? <NotebookMarkdown source={cell.source} /> : cell.kind === "code" ? <NotebookMarkdown source={cell.source} asCode language={language || ""} /> : <pre className="workspace-notebook-raw">{cell.source}</pre>)}
    {!editing && rendered?.outputs.length ? <section className="workspace-notebook-outputs">
      <div className="workspace-notebook-output-label">{t("workbenchNotebookOutputs")}</div>
      {rendered.outputs.map((output, outputIndex) => <NotebookOutput key={`${cell.key}-output-${outputIndex}`} output={output} />)}
    </section> : null}
    {!editing && cell.kind !== "raw" && <div className={`workspace-notebook-add-between-wrap${addMenuOpen ? " is-open" : ""}`} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setAddMenuOpen(false);
    }}>
      <button type="button" className="workspace-notebook-add-between" aria-expanded={addMenuOpen} aria-haspopup="true" onClick={() => setAddMenuOpen((open) => !open)}><Plus size={12} />{t("workbenchNotebookAddBelow")}</button>
      <div className="workspace-notebook-add-menu" role="group" aria-label={t("workbenchNotebookAddBelow")}>
        <button type="button" onClick={() => addCell("code")}><Plus size={12} />{t("workbenchNotebookAddCode")}</button>
        <button type="button" onClick={() => addCell("markdown")}><FileText size={12} />{t("workbenchNotebookAddMarkdown")}</button>
      </div>
    </div>}
  </article>;
});

export function NotebookEditorSurface({ fileName, content, revision, zoomPercent, preview, onChange, t }: Props) {
  const [notebook, setNotebook] = useState<NotebookState>(() => parseNotebook(content));
  const [kernels, setKernels] = useState<WorkspaceNotebookKernel[]>([]);
  const [kernelLoading, setKernelLoading] = useState(true);
  const [kernelError, setKernelError] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [kernelMenuOpen, setKernelMenuOpen] = useState(false);
  const kernelPickerRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const notebookRef = useRef(notebook);
  onChangeRef.current = onChange;
  notebookRef.current = notebook;

  const refreshKernels = useCallback(async () => {
    setKernelLoading(true);
    try {
      setKernels(await window.core.listWorkspaceNotebookKernels());
      setKernelError(false);
    } catch {
      setKernelError(true);
    } finally {
      setKernelLoading(false);
    }
  }, []);

  useEffect(() => { void refreshKernels(); }, [refreshKernels]);
  useEffect(() => {
    if (!kernelMenuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !kernelPickerRef.current?.contains(event.target)) setKernelMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setKernelMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [kernelMenuOpen]);

  const metadata = objectValue(notebook.root.metadata);
  const kernelSpec = objectValue(metadata.kernelspec);
  const vibestudioMetadata = objectValue(metadata.vibestudio);
  const selectedKernel = useMemo(() => kernels.find((kernel) => kernel.id === vibestudioMetadata.kernelId)
    ?? kernels.find((kernel) => kernel.name === kernelSpec.name && (kernel.source !== "wsl" || kernel.distribution === vibestudioMetadata.kernelDistribution)),
  [kernels, vibestudioMetadata.kernelId, vibestudioMetadata.kernelDistribution, kernelSpec.name]);
  const editorZoom = { zoom: zoomPercent / 100 } as CSSProperties;

  const commit = useCallback((root: JsonObject, cells: EditableCell[]) => {
    const next = { root, cells };
    notebookRef.current = next;
    setNotebook(next);
    onChangeRef.current(jsonForNotebook(root, cells));
  }, []);

  const updateSource = useCallback((key: string, source: string) => {
    const current = notebookRef.current;
    const cells = current.cells.map((cell) => cell.key === key ? { ...cell, source } : cell);
    commit(current.root, cells);
  }, [commit]);

  const addCell = useCallback((kind: "code" | "markdown", afterIndex = notebookRef.current.cells.length - 1) => {
    const cell = newCell(kind);
    const cells = [...notebookRef.current.cells];
    cells.splice(afterIndex + 1, 0, cell);
    commit(notebookRef.current.root, cells);
    setEditingKey(cell.key);
  }, [commit]);

  const moveCell = useCallback((index: number, delta: -1 | 1) => {
    const target = index + delta;
    const current = notebookRef.current;
    if (target < 0 || target >= current.cells.length) return;
    const cells = [...current.cells];
    [cells[index], cells[target]] = [cells[target], cells[index]];
    commit(current.root, cells);
  }, [commit]);

  const deleteCell = useCallback((index: number) => {
    const current = notebookRef.current;
    const removed = current.cells[index];
    const cells = current.cells.filter((_, cellIndex) => cellIndex !== index);
    commit(current.root, cells);
    if (removed) setEditingKey((key) => key === removed.key ? null : key);
  }, [commit]);

  const editCell = useCallback((key: string) => setEditingKey((current) => current === key ? null : key), []);

  function selectKernel(kernel: WorkspaceNotebookKernel) {
    const nextMetadata: JsonObject = { ...metadata, kernelspec: { display_name: kernel.displayName, language: kernel.language, name: kernel.name } };
    if (kernel.source === "wsl") {
      nextMetadata.vibestudio = { ...vibestudioMetadata, kernelId: kernel.id, kernelSource: "wsl", kernelDistribution: kernel.distribution };
    } else {
      const custom = { ...vibestudioMetadata };
      delete custom.kernelId;
      delete custom.kernelSource;
      delete custom.kernelDistribution;
      if (Object.keys(custom).length) nextMetadata.vibestudio = custom;
      else delete nextMetadata.vibestudio;
    }
    commit({ ...notebook.root, metadata: nextMetadata }, notebook.cells);
  }

  return <div className="workspace-notebook-stage workspace-notebook-editor">
    <header className="workspace-notebook-editor-toolbar">
      <div className="workspace-notebook-kernel-picker" ref={kernelPickerRef}>
        <label htmlFor="workspace-notebook-kernel">{t("workbenchNotebookKernel")}</label>
        <button id="workspace-notebook-kernel" type="button" className="workspace-notebook-kernel-trigger" disabled={kernelLoading || kernelError || kernels.length === 0} aria-haspopup="listbox" aria-expanded={kernelMenuOpen} onClick={() => setKernelMenuOpen((open) => !open)}>
          <span>{selectedKernel ? `${selectedKernel.source === "wsl" ? `WSL · ${selectedKernel.distribution} · ` : `${t("workbenchNotebookLocal")} · `}${selectedKernel.displayName} (${selectedKernel.language})` : kernelLoading ? t("workbenchNotebookKernelsLoading") : kernelError ? t("workbenchNotebookKernelsError") : kernelSpec.display_name ? `${String(kernelSpec.display_name)} · ${t("workbenchNotebookKernelUnavailable")}` : t("workbenchNotebookNoKernels")}</span>
          <ChevronDown size={13} />
        </button>
        {kernelMenuOpen && <div className="workspace-notebook-kernel-menu" role="listbox" aria-labelledby="workspace-notebook-kernel">
          {kernels.map((kernel) => <button key={kernel.id} type="button" role="option" aria-selected={selectedKernel?.id === kernel.id} onClick={() => { selectKernel(kernel); setKernelMenuOpen(false); }}>
            <span>{kernel.source === "wsl" ? `WSL · ${kernel.distribution} · ` : `${t("workbenchNotebookLocal")} · `}{kernel.displayName} ({kernel.language})</span>
            {selectedKernel?.id === kernel.id && <Check size={13} />}
          </button>)}
        </div>}
      </div>
      <button type="button" className="workspace-notebook-kernel-refresh" disabled={kernelLoading} title={t("workbenchNotebookKernelsRefresh")} aria-label={t("workbenchNotebookKernelsRefresh")} onClick={() => void refreshKernels()}><RefreshCw size={12} className={kernelLoading ? "spin" : ""} />{t("workbenchNotebookKernelsRefresh")}</button>
      <span className="workspace-notebook-editor-hint">{t("workbenchNotebookKernelHint")}</span>
      <span className="workspace-toolbar-spacer" />
      <button type="button" onClick={() => addCell("markdown")}><FileText size={13} />{t("workbenchNotebookAddMarkdown")}</button>
      <button type="button" onClick={() => addCell("code")}><Plus size={13} />{t("workbenchNotebookAddCode")}</button>
    </header>
    <div className="workspace-notebook-zoom-content" style={editorZoom}>
      {notebook.cells.length === 0 && <div className="workspace-notebook-empty">{t("workbenchNotebookEmpty")}</div>}
      {notebook.cells.map((cell, index) => <NotebookCellView
        key={cell.key}
        fileName={fileName}
        revision={revision}
        cell={cell}
        index={index}
        total={notebook.cells.length}
        editing={editingKey === cell.key}
        rendered={cell.originalIndex >= 0 ? preview.cells[cell.originalIndex] : undefined}
        language={preview.language}
        t={t}
        onMove={moveCell}
        onEdit={editCell}
        onDelete={deleteCell}
        onAdd={addCell}
        onSourceChange={updateSource}
      />)}
    </div>
    {preview.truncated && <div className="workspace-notebook-truncated">{t("workbenchNotebookTruncated")}</div>}
  </div>;
}
