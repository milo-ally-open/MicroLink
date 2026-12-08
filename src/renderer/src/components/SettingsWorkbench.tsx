import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Bell, Check, FolderOpen, Languages, Moon, Settings2, SlidersHorizontal, UserRound, Volume2, VolumeX, X, ZoomIn, ZoomOut } from "lucide-react";
import type { DesktopNotificationPreferences, NotificationCategory } from "@shared/contracts/notifications";
import type { AppLanguage } from "@shared/contracts/application";
import type { ProjectWorkspace, UserProfile } from "../model";
import { useI18n } from "../i18n";
import { ChoicePicker } from "./ChoicePicker";

type Section = "profile" | "appearance" | "notifications" | "workspaces" | "agents";
interface Props {
  open: boolean;
  profile: UserProfile;
  workspaces: ProjectWorkspace[];
  theme: "light" | "dark";
  zoomLevel: number;
  onThemeChange: (theme: "light" | "dark") => void;
  onZoomChange: (level: number) => void;
  onClose: () => void;
  onSave: (profile: UserProfile) => void;
  onEditWorkspace: (workspaceId: string) => void;
  onOpenAgentSettings: () => void;
}

const sections: Array<{ id: Section; icon: typeof UserRound; label: string }> = [
  { id: "profile", icon: UserRound, label: "个人资料" },
  { id: "appearance", icon: SlidersHorizontal, label: "外观与语言" },
  { id: "notifications", icon: Bell, label: "通知" },
  { id: "workspaces", icon: FolderOpen, label: "工作区" },
  { id: "agents", icon: Settings2, label: "Agent 与 Harness" }
];

const categoryLabels: Record<NotificationCategory, string> = {
  permission: "权限审批",
  question: "Agent 提问",
  complete: "任务完成",
  failure: "运行失败"
};

export function SettingsWorkbench(props: Props) {
  const { language, setLanguage, t } = useI18n();
  const [section, setSection] = useState<Section>("profile");
  const [name, setName] = useState(props.profile.name);
  const [avatar, setAvatar] = useState(props.profile.avatar);
  const [error, setError] = useState("");
  const [preferences, setPreferences] = useState<DesktopNotificationPreferences | null>(null);
  const [notificationError, setNotificationError] = useState("");

  useEffect(() => {
    if (!props.open) return;
    setName(props.profile.name);
    setAvatar(props.profile.avatar);
    setSection("profile");
    setError("");
    void window.microlink.getNotificationPreferences().then(setPreferences).catch((reason: unknown) => setNotificationError(errorText(reason)));
  }, [props.open, props.profile]);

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
      <SectionHeading title="外观与语言" description="调整 MicroLink 的显示方式。" />
      <div className="settings-option-row"><div><b>主题</b><small>跟随 MicroLink 的界面与窗口外观。</small></div><div className="settings-button-group"><button className={props.theme === "light" ? "selected" : ""} onClick={() => props.onThemeChange("light")}>浅色</button><button className={props.theme === "dark" ? "selected" : ""} onClick={() => props.onThemeChange("dark")}><Moon size={14} />深色</button></div></div>
      <div className="settings-option-row"><div><b><Languages size={15} />语言</b><small>{t("languageHint")}</small></div><div className="settings-picker"><ChoicePicker id="settings-language" value={language} options={[{ value: "zh-CN", name: t("chinese") }, { value: "ja", name: t("japanese") }, { value: "en", name: t("english") }]} onChange={(value) => setLanguage(value as AppLanguage)} /></div></div>
      <div className="settings-option-row"><div><b>界面缩放</b><small>调整聊天区、侧栏和面板的显示大小。</small></div><div className="settings-zoom-control"><button className="secondary-button" onClick={() => props.onZoomChange(Math.max(-4, props.zoomLevel - 0.5))} aria-label="缩小"><ZoomOut size={15} /></button><span>{Math.round(100 * Math.pow(1.2, props.zoomLevel))}%</span><button className="secondary-button" onClick={() => props.onZoomChange(Math.min(4, props.zoomLevel + 0.5))} aria-label="放大"><ZoomIn size={15} /></button><button className="secondary-button" onClick={() => props.onZoomChange(0)}>重置</button></div></div>
    </div>;

    if (section === "notifications") return <div className="settings-workbench-content">
      <SectionHeading title="通知" description="MicroLink 在后台运行时，通过系统通知告知需要你处理的事项。" />
      <div className="settings-card-list">{(Object.keys(categoryLabels) as NotificationCategory[]).map((category) => <label className="settings-toggle-row" key={category}><span><b>{categoryLabels[category]}</b><small>{category === "permission" ? "有操作等待你审批" : category === "question" ? "Agent 正在等待你的回答" : category === "complete" ? "Agent 完成一轮并提供回复" : "Agent 遇到运行错误"}</small></span><input type="checkbox" checked={preferences?.enabled[category] ?? true} disabled={!preferences} onChange={(event) => void updateNotifications({ enabled: { [category]: event.target.checked } })} /></label>)}</div>
      <div className="settings-notification-sound"><div><b><Volume2 size={15} />提示音</b><small>{preferences?.sound.mode === "custom" ? `自定义音频 · ${preferences.sound.path.split(/[\\/]/).pop()}` : preferences?.sound.mode === "none" ? "当前已静音" : "MicroLink 原创内置音效"}</small></div><div className="settings-actions"><button className="secondary-button" onClick={() => void window.microlink.previewNotificationSound().catch((reason: unknown) => setNotificationError(errorText(reason)))}><Volume2 size={14} />试听</button><button className="secondary-button" onClick={() => void window.microlink.chooseNotificationSound().then((next) => { if (next) setPreferences(next); }).catch((reason: unknown) => setNotificationError(errorText(reason)))}>选择音频</button><button className="secondary-button" onClick={() => void updateNotifications({ sound: { mode: "default" } })}>恢复 MicroLink 默认</button><button className="secondary-button" onClick={() => void updateNotifications({ sound: { mode: "none" } })}><VolumeX size={14} />静音</button></div></div>
      {notificationError && <div className="form-error">{notificationError}</div>}
    </div>;

    if (section === "workspaces") return <div className="settings-workbench-content">
      <SectionHeading title="工作区" description="管理项目目录及其 Agent 成员。" />
      <div className="settings-card-list">{props.workspaces.map((workspace) => <div className="settings-workspace-row" key={workspace.id}><FolderOpen size={17} /><span><b>{workspace.name}</b><small>{workspace.folders.length ? workspace.folders.join(" · ") : "尚未关联本地目录"}</small></span><button className="secondary-button" onClick={() => { props.onEditWorkspace(workspace.id); props.onClose(); }}>管理</button></div>)}</div>
    </div>;

    return <div className="settings-workbench-content">
      <SectionHeading title="Agent 与 Harness" description="Harness 连接、Agent 实例、模型、能力和权限审批。" />
      <div className="settings-feature-card"><Settings2 size={22} /><div><b>Agent 配置</b><small>管理 Harness、Agent 实例、模型与运行权限。沿用现有配置页面。</small></div><button className="primary-button" onClick={() => { props.onOpenAgentSettings(); props.onClose(); }}>打开配置</button></div>
    </div>;
  };

  return <div className="modal-backdrop settings-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
    <section className="settings-workbench modal-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <header className="modal-header settings-workbench-header"><div><span className="eyebrow">MICROLINK</span><h2 id="settings-title">设置</h2><p>管理个人资料、外观、通知、工作区和 Agent。</p></div><button type="button" className="icon-button" onClick={props.onClose} aria-label={t("close")}><X size={17} /></button></header>
      <div className="settings-workbench-layout"><nav className="settings-workbench-nav" aria-label="设置分类">{sections.map(({ id, icon: Icon, label }) => <button key={id} className={section === id ? "active" : ""} onClick={() => setSection(id)}><Icon size={16} />{label}</button>)}</nav><div className="settings-workbench-main">{content()}</div></div>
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
