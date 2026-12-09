import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Bell, Check, FolderOpen, Languages, Moon, Puzzle, Settings2, SlidersHorizontal, Sparkles, Trash2, UserRound, Volume2, VolumeX, X, ZoomIn, ZoomOut } from "lucide-react";
import type { DesktopNotificationPreferences, NotificationCategory } from "@shared/contracts/notifications";
import type { AgentConfiguration, AgentUpdate, RuntimeStatus } from "@shared/contracts/agent";
import type { HarnessConfiguration, HarnessId } from "@shared/contracts/harness";
import type { AppLanguage } from "@shared/contracts/application";
import type { PluginCatalogSnapshot } from "@shared/contracts/plugins";
import type { ProjectWorkspace, UserProfile } from "../model";
import { useI18n } from "../i18n";
import { ChoicePicker } from "./ChoicePicker";
import { SettingsDialog } from "./SettingsDialog";

type Section = "profile" | "appearance" | "notifications" | "workspaces" | "agents" | "plugins";
interface Props {
  open: boolean;
  initialSection: "profile" | "agents";
  profile: UserProfile;
  workspaces: ProjectWorkspace[];
  status: RuntimeStatus | null;
  pluginAgents: AgentConfiguration[];
  agentSettingsHarnessId: HarnessId | null;
  theme: "light" | "dark";
  zoomLevel: number;
  onThemeChange: (theme: "light" | "dark") => void;
  onZoomChange: (level: number) => void;
  onClose: () => void;
  onSave: (profile: UserProfile) => void;
  onSaveAgentSettings: (updates: AgentUpdate[], harnesses: HarnessConfiguration[]) => Promise<void>;
  onOpenBrowser: (url: string, kind: "codex" | "deepseek", harnessId: HarnessId, code?: string) => void;
  onEditWorkspace: (workspaceId: string) => void;
  pluginCatalog: PluginCatalogSnapshot;
  onSetPluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>;
  onInstallBundledPlugin: (pluginId: string) => Promise<void>;
  onOpenPluginDirectory: () => Promise<void>;
  onOpenPluginFolder: (pluginId: string) => Promise<void>;
  onRequestDeletePlugin: (pluginId: string) => void;
  onCreatePluginWithAgent: (agentId: string) => void | Promise<void>;
}

const sections: Array<{ id: Section; icon: typeof UserRound; label: string }> = [
  { id: "profile", icon: UserRound, label: "settingsNavProfile" },
  { id: "appearance", icon: SlidersHorizontal, label: "settingsNavAppearance" },
  { id: "notifications", icon: Bell, label: "settingsNavNotifications" },
  { id: "workspaces", icon: FolderOpen, label: "settingsNavWorkspaces" },
  { id: "agents", icon: Settings2, label: "settingsNavAgents" },
  { id: "plugins", icon: Puzzle, label: "settingsNavPlugins" }
];

const categoryLabels: Record<NotificationCategory, string> = {
  permission: "settingsPermission",
  question: "settingsQuestion",
  complete: "settingsComplete",
  failure: "settingsFailure"
};
const categoryDescriptions: Record<NotificationCategory, string> = {
  permission: "settingsPermissionDescription",
  question: "settingsQuestionDescription",
  complete: "settingsCompleteDescription",
  failure: "settingsFailureDescription"
};

export function SettingsWorkbench(props: Props) {
  const { language, setLanguage, t } = useI18n();
  const [section, setSection] = useState<Section>("profile");
  const [name, setName] = useState(props.profile.name);
  const [avatar, setAvatar] = useState(props.profile.avatar);
  const [error, setError] = useState("");
  const [preferences, setPreferences] = useState<DesktopNotificationPreferences | null>(null);
  const [notificationError, setNotificationError] = useState("");
  const [pluginError, setPluginError] = useState("");
  const [pluginAgentId, setPluginAgentId] = useState("");
  const [bundledPluginId, setBundledPluginId] = useState("");

  useEffect(() => {
    if (!props.open) return;
    setName(props.profile.name);
    setAvatar(props.profile.avatar);
    setSection(props.initialSection);
    setError("");
    void window.microlink.getNotificationPreferences().then(setPreferences).catch((reason: unknown) => setNotificationError(errorText(reason)));
  }, [props.open, props.profile, props.initialSection]);

  if (!props.open) return null;

  const chooseAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) { setError(t("imageTypes")); return; }
    if (file.size > 1024 * 1024) { setError(t("avatarSizeLimit")); return; }
    try { setAvatar(await readImage(file)); setError(""); }
    catch { setError(t("avatarReadFailed")); }
  };

  const saveProfile = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim().replace(/[\r\n]+/g, " ").slice(0, 60);
    if (!trimmed) { setError(t("profileNameRequired")); return; }
    props.onSave({ name: trimmed, avatar });
    props.onClose();
  };

  const updateNotifications = async (patch: Parameters<typeof window.microlink.updateNotificationPreferences>[0]) => {
    try {
      setNotificationError("");
      const next = await window.microlink.updateNotificationPreferences(patch);
      setPreferences(next);
    } catch (reason) { setNotificationError(errorText(reason)); }
  };

  const content = () => {
    if (section === "profile") return <form className="settings-workbench-content" onSubmit={saveProfile}>
      <SectionHeading title={t("profileHeading")} description={t("profileSubheading")} />
      <label className="settings-field"><span>{t("userName")}</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} autoFocus /></label>
      <div className="profile-avatar-editor settings-avatar-editor">
        {avatar ? <img src={avatar} alt={t("avatarPreview")} onError={() => setAvatar("")} /> : <span>{name.trim().slice(0, 1) || t("youInitial")}</span>}
        <div><b>{t("personalAvatar")}</b><small>{t("avatarDescription")}</small><div className="profile-avatar-actions"><label className="secondary-button">{avatar ? t("changeAvatar") : t("uploadAvatar")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void chooseAvatar(event)} /></label>{avatar && <button type="button" className="secondary-button" onClick={() => setAvatar("")}>{t("removeAvatar")}</button>}</div></div>
      </div>
      {error && <div className="form-error">{error}</div>}
      <div className="settings-inline-note">{t("localOnly")}</div>
      <div className="settings-content-footer"><button className="primary-button" type="submit"><Check size={15} />{t("saveProfile")}</button></div>
    </form>;

    if (section === "appearance") return <div className="settings-workbench-content">
      <SectionHeading title={t("settingsAppearanceTitle")} description={t("settingsAppearanceDescription")} />
      <div className="settings-option-row"><div><b>{t("settingsTheme")}</b><small>{t("settingsThemeDescription")}</small></div><div className="settings-button-group"><button className={props.theme === "light" ? "selected" : ""} onClick={() => props.onThemeChange("light")}>{t("settingsLight")}</button><button className={props.theme === "dark" ? "selected" : ""} onClick={() => props.onThemeChange("dark")}><Moon size={14} />{t("settingsDark")}</button></div></div>
      <div className="settings-option-row"><div><b><Languages size={15} />{t("language")}</b><small>{t("languageHint")}</small></div><div className="settings-picker"><ChoicePicker id="settings-language" value={language} options={[{ value: "zh-CN", name: t("chinese") }, { value: "ja", name: t("japanese") }, { value: "en", name: t("english") }]} onChange={(value) => setLanguage(value as AppLanguage)} /></div></div>
      <div className="settings-option-row"><div><b>{t("settingsZoom")}</b><small>{t("settingsZoomDescription")}</small></div><div className="settings-zoom-control"><button className="secondary-button" onClick={() => props.onZoomChange(Math.max(-4, props.zoomLevel - 0.5))} aria-label={t("settingsZoomOut")}><ZoomOut size={15} /></button><span>{Math.round(100 * Math.pow(1.2, props.zoomLevel))}%</span><button className="secondary-button" onClick={() => props.onZoomChange(Math.min(4, props.zoomLevel + 0.5))} aria-label={t("settingsZoomIn")}><ZoomIn size={15} /></button><button className="secondary-button" onClick={() => props.onZoomChange(0)}>{t("settingsZoomReset")}</button></div></div>
    </div>;

    if (section === "notifications") return <div className="settings-workbench-content">
      <SectionHeading title={t("settingsNotificationsTitle")} description={t("settingsNotificationsDescription")} />
      <div className="settings-card-list">{(Object.keys(categoryLabels) as NotificationCategory[]).map((category) => <label className="settings-toggle-row" key={category}><span><b>{t(categoryLabels[category])}</b><small>{t(categoryDescriptions[category])}</small></span><input type="checkbox" checked={preferences?.enabled[category] ?? true} disabled={!preferences} onChange={(event) => void updateNotifications({ enabled: { [category]: event.target.checked } })} /></label>)}</div>
      <div className="settings-notification-sound"><div><b><Volume2 size={15} />{t("settingsSound")}</b><small>{preferences?.sound.mode === "custom" ? t("settingsSoundCustom", { name: preferences.sound.path.split(/[\\/]/).pop() ?? "" }) : preferences?.sound.mode === "none" ? t("settingsSoundMuted") : t("settingsSoundDefault")}</small></div><div className="settings-actions"><button className="secondary-button" onClick={() => void window.microlink.previewNotificationSound().catch((reason: unknown) => setNotificationError(errorText(reason)))}><Volume2 size={14} />{t("settingsPreview")}</button><button className="secondary-button" onClick={() => void window.microlink.chooseNotificationSound().then((next) => { if (next) setPreferences(next); }).catch((reason: unknown) => setNotificationError(errorText(reason)))}>{t("settingsChooseAudio")}</button><button className="secondary-button" onClick={() => void updateNotifications({ sound: { mode: "default" } })}>{t("settingsRestoreSound")}</button><button className="secondary-button" onClick={() => void updateNotifications({ sound: { mode: "none" } })}><VolumeX size={14} />{t("settingsMute")}</button></div></div>
      {notificationError && <div className="form-error">{notificationError}</div>}
    </div>;

    if (section === "workspaces") return <div className="settings-workbench-content">
      <SectionHeading title={t("settingsWorkspacesTitle")} description={t("settingsWorkspacesDescription")} />
      <div className="settings-card-list">{props.workspaces.map((workspace) => <div className="settings-workspace-row" key={workspace.id}><FolderOpen size={17} /><span><b>{workspace.name}</b><small>{workspace.folders.length ? workspace.folders.join(" · ") : t("settingsNoLocalFolders")}</small></span><button className="secondary-button" onClick={() => { props.onEditWorkspace(workspace.id); props.onClose(); }}>{t("settingsManage")}</button></div>)}</div>
    </div>;

    if (section === "plugins") return <div className="settings-workbench-content">
      <SectionHeading title={t("settingsPluginsTitle")} description={t("settingsPluginsDescription")} />
      <div className="settings-actions plugin-settings-actions"><button className="secondary-button" onClick={() => void props.onOpenPluginDirectory().catch((reason: unknown) => setPluginError(errorText(reason)))}><FolderOpen size={14} />{t("settingsOpenPluginFolder")}</button><code className="plugin-directory-hint">{t("settingsPluginFolderHint")}</code></div>
      <div className="settings-actions plugin-create-actions"><div className="plugin-agent-picker"><ChoicePicker id="plugin-create-agent" value={pluginAgentId} options={[{ value: "", name: t("settingsPluginChooseAgent") }, ...props.pluginAgents.map((agent) => ({ value: agent.id, name: agent.name }))]} onChange={setPluginAgentId} /></div><button className="secondary-button" disabled={!pluginAgentId} onClick={() => { void props.onCreatePluginWithAgent(pluginAgentId); props.onClose(); }}><Sparkles size={14} />{t("settingsPluginAskAgent")}</button></div>
      {(["browser", "terminal"] as const).filter((id) => !props.pluginCatalog.plugins.some((plugin) => plugin.id === id)).length > 0 && <div className="settings-actions plugin-create-actions"><div className="plugin-agent-picker"><ChoicePicker id="plugin-install-bundled" value={bundledPluginId} options={[{ value: "", name: t("settingsPluginChooseBundled") }, ...(["browser", "terminal"] as const).filter((id) => !props.pluginCatalog.plugins.some((plugin) => plugin.id === id)).map((id) => ({ value: id, name: id === "browser" ? t("browserTab") : t("terminal") }))]} onChange={setBundledPluginId} /></div><button className="secondary-button" disabled={!bundledPluginId} onClick={() => void props.onInstallBundledPlugin(bundledPluginId).then(() => setBundledPluginId("")).catch((reason: unknown) => setPluginError(errorText(reason)))}><FolderOpen size={14} />{t("settingsPluginInstallBundled")}</button></div>}
      <div className="settings-card-list plugin-settings-list">{props.pluginCatalog.plugins.length ? props.pluginCatalog.plugins.map((plugin) => <div className="settings-toggle-row plugin-settings-row" key={plugin.id}>
        <span><b>{plugin.name} <small className="plugin-version">v{plugin.version}</small></b><small>{plugin.description || plugin.id}</small>{plugin.mcpGroups?.map((group) => <small className="plugin-mcp-group" key={group.id}><b>MCP · {group.name}</b>{group.description ? ` — ${group.description}` : ""}<br />{group.toolIds.join(" · ")}</small>)}{plugin.error && <small className="plugin-error">{plugin.error}</small>}</span>
        <div className="plugin-settings-controls"><label className="plugin-switch"><input type="checkbox" checked={plugin.enabled} disabled={plugin.status === "invalid"} onChange={(event) => void props.onSetPluginEnabled(plugin.id, event.target.checked).catch((reason: unknown) => setPluginError(errorText(reason)))} /><span /></label><button type="button" className="icon-button" title={t("settingsPluginEdit")} aria-label={`${t("settingsPluginEdit")}: ${plugin.name}`} onClick={() => void props.onOpenPluginFolder(plugin.id).catch((reason: unknown) => setPluginError(errorText(reason)))}><FolderOpen size={15} /></button><button type="button" className="icon-button plugin-remove-button" title={t("settingsPluginDelete")} aria-label={`${t("settingsPluginDelete")}: ${plugin.name}`} onClick={() => props.onRequestDeletePlugin(plugin.id)}><Trash2 size={15} /></button></div>
      </div>) : <div className="settings-empty-state">{t("settingsNoPlugins")}</div>}</div>
      {pluginError && <div className="form-error">{pluginError}</div>}
    </div>;

    return <div className="settings-workbench-content">
      <SectionHeading title={t("settingsAgentsTitle")} description={t("settingsAgentsDescription")} />
      <SettingsDialog embedded open={props.open} harnessId={props.agentSettingsHarnessId} status={props.status} onClose={() => undefined} onSave={props.onSaveAgentSettings} onOpenBrowser={props.onOpenBrowser} />
    </div>;
  };

  return <div className="modal-backdrop settings-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
    <section className="settings-workbench modal-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header className="modal-header settings-workbench-header"><div><span className="eyebrow">MICROLINK</span><h2 id="settings-title">{t("settingsTitle")}</h2><p>{t("settingsDescription")}</p></div><button type="button" className="icon-button" onClick={props.onClose} aria-label={t("close")}><X size={17} /></button></header>
      <div className="settings-workbench-layout"><nav className="settings-workbench-nav" aria-label={t("settingsNavLabel")}>{sections.map(({ id, icon: Icon, label }) => <button key={id} className={section === id ? "active" : ""} onClick={() => setSection(id)}><Icon size={16} />{t(label)}</button>)}</nav><div className="settings-workbench-main">{content()}</div></div>
    </section>
  </div>;
}

function SectionHeading({ title, description }: { title: string; description: string }) { return <div className="settings-section-heading"><h3>{title}</h3><p>{description}</p></div>; }
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Invalid image"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
}
