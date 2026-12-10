import { useEffect, useMemo, useState } from "react";
import { FileCode2, Search } from "lucide-react";
import type { TurnChangedFile } from "../workspaceTurnDiff";
import { useI18n } from "../i18n";
import { FileTypeIcon } from "./FileTypeIcon";

export function TurnChangesCard({ files, onOpen, onOpenFile }: { files: TurnChangedFile[]; onOpen: () => void; onOpenFile: (file: TurnChangedFile) => void }) {
  const { t } = useI18n();
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  return <section className="turn-changes-card">
    <div className="turn-changes-card-head">
      <span className="turn-changes-mark"><FileCode2 size={17} /></span>
      <div><b>{t("turnChangesEdited", { count: files.length })}</b><small><span>+{additions}</span> <em>-{deletions}</em></small></div>
      <button type="button" className="secondary-button" onClick={onOpen}>{t("turnChangesView")}</button>
    </div>
    <div className="turn-changes-preview">{files.slice(0, 3).map((file) => <button type="button" key={`${file.folderIndex}:${file.path}`} onClick={() => onOpenFile(file)} title={file.path}><span>{file.path}</span><small><i>+{file.additions}</i> <em>-{file.deletions}</em></small></button>)}</div>
    {files.length > 3 && <div className="turn-changes-more">{t("turnChangesMore", { count: files.length - 3 })}</div>}
  </section>;
}

interface Props {
  changedFiles: TurnChangedFile[];
  initialSelectedKey?: string;
}

export function TurnChangesPanel({ changedFiles, initialSelectedKey = "" }: Props) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const [selectedKey, setSelectedKey] = useState(initialSelectedKey);
  useEffect(() => setSelectedKey(initialSelectedKey), [initialSelectedKey]);
  const selected = changedFiles.find((file) => `${file.folderIndex}:${file.path}` === selectedKey) ?? changedFiles[0];

  const visibleFiles = useMemo(() => {
    const query = filter.trim().toLocaleLowerCase();
    return changedFiles.filter((file) => file.path.toLocaleLowerCase().includes(query));
  }, [changedFiles, filter]);

  return <section className="turn-changes-panel">
    <aside className="turn-changes-sidebar">
      <div className="turn-changes-search"><Search size={14} /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={t("turnChangesFilter")} /></div>
      <div className="turn-changes-mode is-active"><FileCode2 size={14} />{t("turnChangesChangedFiles")}<span>{changedFiles.length}</span></div>
      {visibleFiles.map((file) => <button type="button" key={`${file.folderIndex}:${file.path}`} className={`turn-changes-file${file.path === selected?.path && file.folderIndex === selected?.folderIndex ? " is-selected" : ""}`} onClick={() => setSelectedKey(`${file.folderIndex}:${file.path}`)} title={file.path}>
        <FileTypeIcon fileName={file.path} compact /><span>{file.path}</span>
        <small className={file.status}>+{file.additions} -{file.deletions}</small>
      </button>)}
      {!visibleFiles.length && <p className="turn-changes-empty">{t("turnChangesNoChanges")}</p>}
    </aside>
    <div className="turn-changes-diff">
      {selected ? <>
        <header><FileTypeIcon fileName={selected.path} compact /><b>{selected.path}</b><small>+{selected.additions} <em>-{selected.deletions}</em></small></header>
        {selected.patch ? <pre>{selected.patch.split("\n").filter((line) => !line.startsWith("Index: ") && !line.startsWith("===")).map((line, index) => <span key={index} className={line.startsWith("+") && !line.startsWith("+++") ? "added" : line.startsWith("-") && !line.startsWith("---") ? "deleted" : line.startsWith("@@") ? "hunk" : ""}>{line}{"\n"}</span>)}</pre> : <p>{t("turnChangesNoTextDiff")}</p>}
      </> : <p>{t("turnChangesNoChanges")}</p>}
    </div>
  </section>;
}
