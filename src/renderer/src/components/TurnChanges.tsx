import { useEffect, useMemo, useState } from "react";
import { FileCode2, Folder, Search } from "lucide-react";
import type { ProjectWorkspace } from "../model";
import type { TurnChangedFile } from "../workspaceTurnDiff";
import { useI18n } from "../i18n";
import { FileTypeIcon } from "./FileTypeIcon";

export function TurnChangesCard({ files, onOpen }: { files: TurnChangedFile[]; onOpen: () => void }) {
  const { t } = useI18n();
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  return <section className="turn-changes-card">
    <div className="turn-changes-card-head">
      <span className="turn-changes-mark"><FileCode2 size={17} /></span>
      <div><b>{t("turnChangesEdited", { count: files.length })}</b><small><span>+{additions}</span> <em>-{deletions}</em></small></div>
      <button type="button" className="secondary-button" onClick={onOpen}>{t("turnChangesView")}</button>
    </div>
    <div className="turn-changes-preview">{files.slice(0, 3).map((file) => <div key={`${file.folderIndex}:${file.path}`}><span>{file.path}</span><small><i>+{file.additions}</i> <em>-{file.deletions}</em></small></div>)}</div>
    {files.length > 3 && <div className="turn-changes-more">{t("turnChangesMore", { count: files.length - 3 })}</div>}
  </section>;
}

interface Props {
  workspace: ProjectWorkspace | null;
  changedFiles: TurnChangedFile[];
  onOpenFile: (folderIndex: number, path: string) => void;
}

export function TurnChangesPanel({ workspace, changedFiles, onOpenFile }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"all" | "changed">("changed");
  const [filter, setFilter] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [allFiles, setAllFiles] = useState<Array<{ folderIndex: number; path: string; kind: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const selected = changedFiles.find((file) => `${file.folderIndex}:${file.path}` === selectedKey) ?? changedFiles[0];
  const workspaceFolderCount = workspace?.folderAssociations?.length ?? workspace?.folders.length ?? 0;

  useEffect(() => {
    if (mode !== "all" || !workspace) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    const files: Array<{ folderIndex: number; path: string; kind: string }> = [];
    const dirs = Array.from({ length: workspaceFolderCount }, (_, folderIndex) => ({ folderIndex, path: "", depth: 0 }));
    void (async () => {
      while (dirs.length && files.length < 3000) {
        const current = dirs.shift()!;
        let entries;
        try { entries = await window.core.listWorkspaceDirectory(workspace.id, current.folderIndex, current.path); }
        catch { continue; }
        for (const entry of entries) {
          if (entry.kind === "directory") {
            if (current.depth < 12) dirs.push({ folderIndex: current.folderIndex, path: entry.relativePath, depth: current.depth + 1 });
          } else files.push({ folderIndex: current.folderIndex, path: entry.relativePath, kind: entry.kind });
          if (files.length >= 3000) break;
        }
      }
      if (active) setAllFiles(files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" })));
    })().catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mode, workspace?.id, workspaceFolderCount]);

  const visibleFiles = useMemo(() => {
    const source = mode === "all" ? allFiles : changedFiles;
    const query = filter.trim().toLocaleLowerCase();
    return source.filter((file) => file.path.toLocaleLowerCase().includes(query));
  }, [allFiles, changedFiles, filter, mode]);

  return <section className="turn-changes-panel">
    <aside className="turn-changes-sidebar">
      <div className="turn-changes-search"><Search size={14} /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("turnChangesFilter")} /></div>
      <button type="button" className={`turn-changes-mode${mode === "all" ? " is-active" : ""}`} onClick={() => setMode("all")}><Folder size={14} />{t("turnChangesAllFiles")}</button>
      <button type="button" className={`turn-changes-mode${mode === "changed" ? " is-active" : ""}`} onClick={() => setMode("changed")}><FileCode2 size={14} />{t("turnChangesChangedFiles")}<span>{changedFiles.length}</span></button>
      {loading && <p className="turn-changes-empty">{t("loading")}</p>}
      {!loading && loadError && <p className="turn-changes-empty">{loadError}</p>}
      {!loading && visibleFiles.map((file) => <button type="button" key={`${file.folderIndex}:${file.path}`} className={`turn-changes-file${selected && mode === "changed" && file.path === selected.path && "status" in file ? " is-selected" : ""}`} onClick={() => mode === "all" ? onOpenFile(file.folderIndex, file.path) : setSelectedKey(`${file.folderIndex}:${file.path}`)} title={file.path}>
        <FileTypeIcon fileName={file.path} compact /><span>{file.path}</span>
        {mode === "changed" && "status" in file && <small className={file.status}>+{file.additions} -{file.deletions}</small>}
      </button>)}
      {!loading && !visibleFiles.length && <p className="turn-changes-empty">{mode === "all" ? t("turnChangesNoFiles") : t("turnChangesNoChanges")}</p>}
    </aside>
    <div className="turn-changes-diff">
      {mode === "all" ? <p>{t("turnChangesAllHint")}</p> : selected ? <>
        <header><FileTypeIcon fileName={selected.path} compact /><b>{selected.path}</b><small>+{selected.additions} <em>-{selected.deletions}</em></small></header>
        {selected.patch ? <pre>{selected.patch.split("\n").filter((line) => !line.startsWith("Index: ") && !line.startsWith("===")).map((line, index) => <span key={index} className={line.startsWith("+") && !line.startsWith("+++") ? "added" : line.startsWith("-") && !line.startsWith("---") ? "deleted" : line.startsWith("@@") ? "hunk" : ""}>{line}{"\n"}</span>)}</pre> : <p>{t("turnChangesNoTextDiff")}</p>}
      </> : <p>{t("turnChangesNoChanges")}</p>}
    </div>
  </section>;
}
