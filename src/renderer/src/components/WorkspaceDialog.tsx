import { useEffect, useState, type FormEvent } from "react";
import { FolderPlus, Plus, X } from "lucide-react";
import type { AgentConfiguration } from "@shared/contracts/agent";
import type { HarnessConfiguration } from "@shared/contracts/harness";
import { uniqueWorkspaceFolders, type ProjectWorkspace } from "../model";
import { useI18n } from "../i18n";
import { AgentAvatar } from "./AgentAvatar";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { RemoteWorkspacePicker } from "./workspace/RemoteWorkspacePicker";
import type { WorkspaceFolderAssociation } from "@shared/contracts/workspace";

interface Props {
  open: boolean;
  workspace: ProjectWorkspace | null;
  agents: AgentConfiguration[];
  harnesses: HarnessConfiguration[];
  onClose: () => void;
  onChooseFolders: () => Promise<string[] | null>;
  onCreate: (name: string, description: string, folders: string[], memberAgentIds: string[], folderAssociations: WorkspaceFolderAssociation[]) => void;
  onSave: (id: string, name: string, description: string, folders: string[], memberAgentIds: string[], folderAssociations: WorkspaceFolderAssociation[]) => void;
}

export function WorkspaceDialog({ open, workspace, agents, harnesses, onClose, onChooseFolders, onCreate, onSave }: Props) {
  const { t } = useI18n();
  const availableAgentIds = agents.map((agent) => agent.id);
  const availableAgentKey = availableAgentIds.join("\0");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [folderAssociations, setFolderAssociations] = useState<WorkspaceFolderAssociation[]>([]);
  const [remoteHostNames, setRemoteHostNames] = useState<Record<string, string>>({});
  const [remotePickerOpen, setRemotePickerOpen] = useState(false);
  const [memberAgentIds, setMemberAgentIds] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      const existingAgentIds = availableAgentKey ? availableAgentKey.split("\0") : [];
      setName(workspace?.name ?? "");
      setDescription(workspace?.description ?? "");
      setFolders(workspace ? [...workspace.folders] : []);
      const associations = workspace?.folderAssociations?.length
        ? workspace.folderAssociations
        : (workspace?.folders ?? []).map((path, index) => ({ id: `local-${index}`, kind: "local" as const, path }));
      setFolderAssociations(associations);
      setRemotePickerOpen(false);
      void window.microlink.listRemoteConnections().then((profiles) => setRemoteHostNames(Object.fromEntries(profiles.map((profile) => [profile.id, profile.name])))).catch(() => undefined);
      setMemberAgentIds(workspace?.memberAgentIds ? workspace.memberAgentIds.filter((id) => existingAgentIds.includes(id)) : existingAgentIds);
      setError("");
    }
  }, [open, workspace?.id, availableAgentKey]);

  if (!open) return null;

  const addFolders = async () => {
    const selected = await onChooseFolders();
    if (selected?.length) {
      const unique = uniqueWorkspaceFolders([...folders, ...selected]);
      const currentLocal = folderAssociations.filter((association) => association.kind === "local").length;
      const additions = unique.length - currentLocal;
      if (folderAssociations.length + additions > 20) { setError(t("workspaceFolderLimit")); return; }
      setFolders(unique);
      setFolderAssociations((current) => {
        const known = new Set(current.filter((association) => association.kind === "local").map((association) => association.path.toLowerCase()));
        return [...current, ...selected.filter((path) => !known.has(path.toLowerCase())).map((path) => ({ id: crypto.randomUUID(), kind: "local" as const, path }))];
      });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { setError(t("workspaceNameRequired")); return; }
    const localFolders = uniqueWorkspaceFolders(folderAssociations.filter((association) => association.kind === "local").map((association) => association.path));
    if (workspace) onSave(workspace.id, name.trim(), description.trim(), localFolders, memberAgentIds, folderAssociations);
    else onCreate(name.trim(), description.trim(), localFolders, memberAgentIds, folderAssociations);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <form className="workspace-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title" onSubmit={submit}>
        <header className="modal-header"><div><span className="eyebrow">{workspace ? t("workspaceEditEyebrow") : t("projectSpaceEyebrow")}</span><h2 id="workspace-dialog-title">{workspace ? t("workspaceEditTitle") : t("workspaceNewTitle")}</h2></div><button type="button" className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button></header>
        <div className="workspace-dialog-body">
          <label className="workspace-name-field"><span>{t("workspaceNameLabel")}</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder={t("workspaceNamePlaceholder")} maxLength={60} /></label>
          <label className="workspace-description-field"><span>{t("workspaceDescriptionLabel")} <small>{t("optional")}</small></span><textarea rows={2} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t("workspacePurpose")} maxLength={240} /></label>
          <div className="workspace-folders-heading"><div><b>{t("linkedLocalPaths")}</b><small>{t("multipleFoldersHint")}</small></div><button type="button" className="secondary-button" onClick={() => void addFolders()}><FolderPlus size={14} />{t("chooseFolders")}</button></div>
          <div className="workspace-folder-picker-list">
            {folderAssociations.filter((association) => association.kind === "local").length ? folderAssociations.filter((association): association is Extract<WorkspaceFolderAssociation, { kind: "local" }> => association.kind === "local").map((folder) => (
              <div className="workspace-folder-chip" key={folder.id}><span title={folder.path}>{folder.path}</span><button type="button" aria-label={`${t("delete")} ${folder.path}`} onClick={() => { setFolderAssociations((current) => current.filter((item) => item.id !== folder.id)); setFolders((current) => current.filter((item) => item !== folder.path)); }}><X size={13} /></button></div>
            )) : <div className="workspace-folder-placeholder"><Plus size={15} /><span>{t("createThenAddFolders")}</span></div>}
          </div>
          <div className="workspace-folders-heading remote-associations-heading"><div><b>{t("linkedRemotePaths")}</b><small>{t("remoteSelectHost")}</small></div><button type="button" className="secondary-button" onClick={() => setRemotePickerOpen(true)}><Plus size={14} />{t("remoteWorkspaceAdd")}</button></div>
          <div className="workspace-folder-picker-list remote-associated-list">
            {folderAssociations.filter((association) => association.kind === "remote").map((folder) => folder.kind === "remote" ? <div className="workspace-folder-chip remote-folder-chip" key={folder.id}><span title={`${remoteHostNames[folder.connectionId] ?? folder.connectionId}:${folder.path}`}><b>{remoteHostNames[folder.connectionId] ?? folder.connectionId}</b><small>{folder.path}</small></span><button type="button" aria-label={`${t("delete")} ${folder.path}`} onClick={() => setFolderAssociations((current) => current.filter((item) => item.id !== folder.id))}><X size={13} /></button></div> : null)}
            {!folderAssociations.some((association) => association.kind === "remote") && <div className="workspace-folder-placeholder"><Plus size={15} /><span>{t("remoteNoFolders")}</span></div>}
          </div>
          <p className="workspace-scope-hint">{t("workspaceScopeHint")}</p>
          <div className="workspace-members-heading"><div><b>{t("workspaceMembers")}</b><small>{t("workspaceMembersHint")}</small></div><span>{t("workspaceMemberCount", { count: memberAgentIds.length })}</span></div>
          <div className="workspace-members-list">
            {harnesses.map((harness) => {
              const harnessAgents = agents.filter((agent) => agent.harnessId === harness.id);
              if (!harnessAgents.length) return null;
              return <section className="workspace-member-group" key={harness.id}>
                <div className="workspace-member-harness"><span className={`agent-avatar harness-avatar provider-${harness.id}`}><AgentBrandLogo harnessId={harness.id} name={harness.name} /></span><b>{harness.name}</b></div>
                {harnessAgents.map((agent) => <label className="workspace-member-option" key={agent.id}>
                  <input type="checkbox" checked={memberAgentIds.includes(agent.id)} onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setMemberAgentIds((current) => checked
                      ? current.includes(agent.id) ? current : [...current, agent.id]
                      : current.filter((id) => id !== agent.id));
                  }} />
                  <AgentAvatar agent={agent} />
                  <span><b>{agent.name}</b><small>{agent.role}</small></span>
                </label>)}
              </section>;
            })}
            {!agents.length && <div className="workspace-folder-placeholder">{t("workspaceNoMembers")}</div>}
          </div>
        </div>
        {error && <div className="form-error">{error}</div>}
        <footer className="workspace-dialog-footer"><span>{workspace ? t("saveWorkspaceNow") : t("createWorkspaceAndChat")}</span><button className="primary-button" type="submit">{workspace ? t("saveChanges") : t("createWorkspaceAction")}</button></footer>
      </form>
      <RemoteWorkspacePicker open={remotePickerOpen} onClose={() => setRemotePickerOpen(false)} onAttach={(associations) => {
        type RemoteAssociation = Extract<WorkspaceFolderAssociation, { kind: "remote" }>;
        const remoteKey = (item: RemoteAssociation) => `${item.connectionId}\0${item.path}`;
        const existingAssociations = folderAssociations.filter((item): item is RemoteAssociation => item.kind === "remote");
        const existing = new Set(existingAssociations.map(remoteKey));
        const additions = associations.filter((item): item is RemoteAssociation => item.kind === "remote" && !existing.has(remoteKey(item)));
        if (folderAssociations.length + additions.length > 20) { setError(t("workspaceFolderLimit")); return false; }
        setFolderAssociations((current) => {
          const known = new Set(current.filter((item): item is RemoteAssociation => item.kind === "remote").map(remoteKey));
          return [...current, ...additions.filter((item) => !known.has(remoteKey(item)))];
        });
        void window.microlink.listRemoteConnections().then((profiles) => setRemoteHostNames(Object.fromEntries(profiles.map((profile) => [profile.id, profile.name])))).catch(() => undefined);
        setError("");
        return true;
      }} />
    </div>
  );
}
