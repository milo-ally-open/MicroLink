import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Check, ImagePlus, Plus, Trash2, X } from "lucide-react";
import type { AgentCapabilitySettings, AgentConfiguration, AgentModelCatalog, AgentPermissionProfile, AgentUpdate, ReasoningEffort } from "@shared/contracts/agent";
import type { HarnessExtensionInventory, HarnessId } from "@shared/contracts/harness";
import type { RemoteConnectionProfile, WorkspaceFolderAssociation } from "@shared/contracts/workspace";
import { defaultCapabilitiesFor } from "@shared/agentCapabilities";
import { remoteFolderPermissionKey } from "@shared/workspaceRemotePermission";
import { AgentAvatar } from "./AgentAvatar";
import { useI18n } from "../i18n";
import { ReasoningEffortField } from "./ReasoningEffortField";
import { AgentCapabilitiesEditor } from "./AgentCapabilitiesEditor";
import { getAgentPromptMessages, isDefaultAgentPrompt } from "@shared/agentPromptI18n";

interface Props {
  open: boolean;
  harnessId: HarnessId | null;
  mode: "create" | "edit";
  agentToEdit: AgentConfiguration | null;
  baseAgent: AgentConfiguration | null;
  existingCount: number;
  workspaceFolders: string[];
  workspaceAssociations: WorkspaceFolderAssociation[];
  onClose: () => void;
  onConfirm: (agent: AgentUpdate) => Promise<void>;
}

export function AgentInstanceDialog({ open, harnessId, mode, agentToEdit, baseAgent, existingCount, workspaceFolders, workspaceAssociations, onClose, onConfirm }: Props) {
  const { t, language } = useI18n();
  const sourceAgent = mode === "edit" ? agentToEdit : baseAgent;
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [model, setModel] = useState("");
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>("");
  const [instructions, setInstructions] = useState("");
  const [avatar, setAvatar] = useState("");
  const [capabilities, setCapabilities] = useState<AgentCapabilitySettings>(() => defaultCapabilitiesFor("codex"));
  const [permission, setPermission] = useState<AgentPermissionProfile>(() => ({ mode: "workspace-write", readOnlyFolders: [] }));
  const [extensionInventory, setExtensionInventory] = useState<HarnessExtensionInventory | null>(null);
  const [avatarError, setAvatarError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modelCatalog, setModelCatalog] = useState<AgentModelCatalog | null>(null);
  const [modelCatalogLoading, setModelCatalogLoading] = useState(false);
  const [remoteConnections, setRemoteConnections] = useState<RemoteConnectionProfile[]>([]);
  const modelCatalogRequest = useRef(0);
  const modelCatalogLoadedFor = useRef<string | null>(null);
  const modelCatalogLoadingFor = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !harnessId) return;
    let current = true;
    setExtensionInventory(null);
    void window.microlink.getExtensionInventory().then((inventory) => {
      if (current) setExtensionInventory(inventory[harnessId]);
    }).catch(() => {
      if (current) setExtensionInventory(null);
    });
    return () => { current = false; };
  }, [open, harnessId]);

  useEffect(() => {
    if (!open || !workspaceAssociations.some((association) => association.kind === "remote")) return;
    let current = true;
    void window.microlink.listRemoteConnections().then((connections) => {
      if (current) setRemoteConnections(connections);
    }).catch(() => {
      if (current) setRemoteConnections([]);
    });
    return () => { current = false; };
  }, [open, workspaceAssociations]);

  const refreshModelCatalog = useCallback(async (agentId: string, modelId: string) => {
    const requestedModel = modelId.trim();
    if (modelCatalogLoadedFor.current === requestedModel || modelCatalogLoadingFor.current === requestedModel) return;
    const requestId = ++modelCatalogRequest.current;
    modelCatalogLoadingFor.current = requestedModel;
    setModelCatalogLoading(true);
    try {
      const catalog = await window.microlink.listAgentModels(agentId, requestedModel);
      if (modelCatalogRequest.current === requestId) {
        modelCatalogLoadedFor.current = requestedModel;
        setModelCatalog(catalog);
      }
    } catch {
      if (modelCatalogRequest.current === requestId) setModelCatalog(null);
    } finally {
      if (modelCatalogRequest.current === requestId) {
        modelCatalogLoadingFor.current = null;
        setModelCatalogLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!open || !harnessId) return;
    const sourceAgent = mode === "edit" ? agentToEdit : baseAgent;
    if (!sourceAgent) return;
    const harnessLabel = sourceAgent.harnessName || harnessId;
    setName(mode === "edit" ? sourceAgent.name : t("agentInstanceName", { harness: harnessLabel, count: existingCount + 1 }));
    setRole(sourceAgent.role);
    setDescription(sourceAgent.description);
    setModel(sourceAgent.model);
    setReasoningEffort(sourceAgent.reasoningEffort ?? "");
    setInstructions(sourceAgent.instructions);
    setAvatar(mode === "edit" ? sourceAgent.avatar ?? "" : "");
    setCapabilities(sourceAgent.capabilities ?? defaultCapabilitiesFor(sourceAgent.harnessProfile));
    setPermission(sourceAgent.permission ?? { mode: "workspace-write", codexMode: "ask", readOnlyFolders: [] });
    setAvatarError("");
    setError("");
    modelCatalogRequest.current += 1;
    modelCatalogLoadedFor.current = null;
    modelCatalogLoadingFor.current = null;
    setModelCatalog(null);
    if (sourceAgent.harnessProfile === "deepseek" && sourceAgent.configured) void refreshModelCatalog(sourceAgent.id, sourceAgent.model);
    else setModelCatalogLoading(false);
  }, [open, harnessId, mode, agentToEdit?.id, agentToEdit?.configured, agentToEdit?.model, baseAgent?.id, baseAgent?.configured, baseAgent?.model, existingCount, refreshModelCatalog, t]);

  useEffect(() => {
    if (!open || !sourceAgent || !isDefaultAgentPrompt(sourceAgent.instructions)) return;
    setInstructions((current) => current === "" || isDefaultAgentPrompt(current)
      ? getAgentPromptMessages(language).defaultAgentPrompt
      : current);
  }, [open, language, sourceAgent?.id]);

  if (!open || !harnessId || !sourceAgent) return null;
  const harnessLabel = sourceAgent.harnessName || harnessId;

  const chooseAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) { setAvatarError(t("imageTypes")); return; }
    if (file.size > 1024 * 1024) { setAvatarError(t("avatarSizeLimit")); return; }
    try {
      setAvatar(await readImage(file));
      setAvatarError("");
    } catch { setAvatarError(t("avatarReadFailed")); }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cleanName = name.trim().slice(0, 60);
    const cleanRole = role.trim().slice(0, 100);
    const cleanDescription = description.trim().slice(0, 1000);
    if (!cleanName || !cleanRole) { setError(t("agentFieldsRequired")); return; }
    if (model.length > 180 || /[\r\n\0]/.test(model)) { setError(t("invalidModelId")); return; }
    if (sourceAgent.harnessProfile === "deepseek" && reasoningEffort && modelCatalogLoading) { setError(t("loadingEffortOptions")); return; }
    if (sourceAgent.harnessProfile === "deepseek" && reasoningEffort && modelCatalog && (!modelCatalog.reasoningOption?.advertised || !modelCatalog.reasoningOption.options.some((option) => option.value === reasoningEffort))) {
      setError(t("unsupportedEffortSave", { name: cleanName }));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onConfirm({
        id: mode === "edit" ? sourceAgent.id : `${harnessId}-${crypto.randomUUID().slice(0, 8)}`,
        harnessId,
        name: cleanName,
        role: cleanRole,
        description: cleanDescription,
        instructions,
        avatar,
        model: model.trim(),
        reasoningEffort,
        capabilities,
        permission
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
      <form className="agent-instance-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="agent-instance-title" onSubmit={(event) => void submit(event)}>
        <header className="modal-header">
          <div><span className="eyebrow">{mode === "edit" ? t("editAgentEyebrow") : t("newAgentEyebrow")}</span><h2 id="agent-instance-title">{mode === "edit" ? t("editAgentTitle", { name: sourceAgent.name }) : t("createAgentTitle", { name: harnessLabel })}</h2><p>{mode === "edit" ? t("editAgentDescription") : t("createAgentDescription")}</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t("close")} disabled={saving}><X size={17} /></button>
        </header>
        <div className="agent-instance-body">
          <div className="instance-identity-heading">
            <div className="instance-avatar-control">
              <AgentAvatar agent={{ id: "preview", harnessId, harnessName: harnessLabel, name: name || harnessLabel, avatar }} className="agent-avatar instance-avatar-preview" />
              <div className="instance-avatar-actions">
                <label className="secondary-button"><ImagePlus size={13} />{t("uploadAvatar")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void chooseAvatar(event)} /></label>
                {avatar && <button type="button" className="secondary-button" onClick={() => setAvatar("")}><Trash2 size={13} />{t("restoreLogo")}</button>}
              </div>
            </div>
            <small>{t("keepHarnessLogo")}</small>
          </div>
          {avatarError && <p className="avatar-upload-error">{avatarError}</p>}
          <div className="instance-field-grid">
            <label><span>{t("agentName")}</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoFocus placeholder={t("agentNamePlaceholder")} /></label>
            <label><span>{t("role")}</span><input value={role} onChange={(event) => setRole(event.target.value)} maxLength={100} placeholder={t("rolePlaceholder")} /></label>
          </div>
          <label className="instance-description-field"><span>{t("description")}</span><input value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} placeholder={t("agentDescription")} /></label>
          <label className="instance-model-field"><span>{t("agentModelId")}</span><input value={model} onChange={(event) => setModel(event.target.value)} onBlur={(event) => { if (sourceAgent.harnessProfile === "deepseek" && sourceAgent.configured) void refreshModelCatalog(sourceAgent.id, event.currentTarget.value); }} maxLength={180} spellCheck={false} placeholder={t("inheritHarnessModel")} /></label>
          <ReasoningEffortField profile={sourceAgent.harnessProfile} agentId={sourceAgent.id} value={reasoningEffort} catalog={modelCatalog} loading={modelCatalogLoading} onChange={setReasoningEffort} className="instance-model-field" />
          <label className="instance-prompt-field"><span>{t("instructions")} <small>{t("variables")}</small></span><textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} rows={8} maxLength={20000} spellCheck={false} /></label>
          <section className="agent-settings-section permission-settings-section" aria-labelledby={`permission-section-${sourceAgent.id}`}>
            <div className="agent-settings-section-heading">
              <div><span className="section-eyebrow">{t("permissionHeading")}</span><h3 id={`permission-section-${sourceAgent.id}`}>{t("permissionHeading")}</h3><p>{t("permissionModeHelp")}</p></div>
            </div>
            <div className="permission-scope-picker" role="group" aria-label={t("permissionScopeLabel")}>
              {(sourceAgent.harnessProfile === "codex"
                ? (["ask", "auto", "full"] as const).map((mode) => <button key={mode} type="button" className={(permission.codexMode ?? "ask") === mode ? "selected" : ""} onClick={() => setPermission((current) => ({ ...current, codexMode: mode }))}>{t(mode === "ask" ? "codexPermissionAsk" : mode === "auto" ? "codexPermissionAuto" : "codexPermissionFull")}</button>)
                : (["read-only", "workspace-write", "danger-full-access"] as const).map((mode) => <button key={mode} type="button" className={permission.mode === mode ? "selected" : ""} onClick={() => setPermission((current) => ({ ...current, mode }))}>{t(mode === "read-only" ? "permissionModeReadOnly" : mode === "workspace-write" ? "permissionModeWorkspace" : "permissionModeFull")}</button>))}
            </div>
            {(sourceAgent.harnessProfile !== "codex" && workspaceFolders.length > 1 || workspaceAssociations.some((association) => association.kind === "remote")) && <div className="permission-readonly-list">
              <small>{t("permissionReadOnlyLabel")}</small>
              {sourceAgent.harnessProfile !== "codex" && workspaceFolders.map((folder) => <label key={`local:${folder}`} className="permission-readonly-option">
                <input type="checkbox" checked={permission.readOnlyFolders.includes(folder)} disabled={permission.mode !== "workspace-write"} onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setPermission((current) => ({
                    ...current,
                    readOnlyFolders: checked
                      ? [...new Set([...current.readOnlyFolders, folder])]
                      : current.readOnlyFolders.filter((entry) => entry !== folder)
                  }));
                }} />
                <span title={folder}>{folder}</span>
              </label>)}
              {workspaceAssociations.filter((association): association is Extract<WorkspaceFolderAssociation, { kind: "remote" }> => association.kind === "remote").map((association) => {
                const connection = remoteConnections.find((item) => item.id === association.connectionId);
                const permissionKey = remoteFolderPermissionKey(association.connectionId, association.path);
                const label = `${connection?.name ?? association.connectionId}:${association.path}`;
                return <label key={`remote:${association.id}`} className="permission-readonly-option">
                  <input type="checkbox" checked={permission.readOnlyFolders.includes(permissionKey)} onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setPermission((current) => ({
                      ...current,
                      readOnlyFolders: checked
                        ? [...new Set([...current.readOnlyFolders, permissionKey])]
                        : current.readOnlyFolders.filter((entry) => entry !== permissionKey)
                    }));
                  }} />
                  <span title={label}>{label}</span>
                </label>;
              })}
            </div>}
            <small className="permission-harness-note">{t("permissionHarnessNote")}</small>
          </section>
          <AgentCapabilitiesEditor profile={sourceAgent.harnessProfile} value={capabilities} inventory={extensionInventory} onChange={setCapabilities} />
          {error && <div className="form-error instance-form-error">{error}</div>}
        </div>
        <footer className="modal-footer"><span>{mode === "edit" ? t("saveUpdatesExistingAgent") : t("confirmCreatesAgent", { name: harnessLabel })}</span><button className="primary-button" type="submit" disabled={saving}>{saving ? <span className="button-spinner" /> : mode === "edit" ? <Check size={15} /> : <Plus size={15} />}{saving ? t("saving") : mode === "edit" ? t("saveChangesAction") : t("addAgentAction")}</button></footer>
      </form>
    </div>
  );
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}
