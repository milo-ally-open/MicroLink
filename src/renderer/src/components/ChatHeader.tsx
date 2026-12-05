import { Moon, PanelRightClose, PanelRightOpen, SquareTerminal, Sun } from "lucide-react";
import type { Conversation } from "../model";
import { useI18n } from "../i18n";

interface Props {
  conversation: Conversation;
  workspaceName: string;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  terminalOpen: boolean;
  onToggleTerminal: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  /** Pending approvals, shown on the toggle while the inspector is collapsed. */
  pendingPermissions?: number;
}

export function ChatHeader({ conversation, workspaceName, theme, onToggleTheme, terminalOpen, onToggleTerminal, inspectorOpen, onToggleInspector, pendingPermissions = 0 }: Props) {
  const { t } = useI18n();
  const title = !conversation.titleManuallySet && conversation.messages.length === 0 && conversation.title === "新的协作"
    ? t("unnamedConversation")
    : conversation.title || t("unnamedConversation");

  return (
    <header className="chat-header">
      <div className="chat-title-stack">
        <div className="breadcrumb"><span>{workspaceName}</span><span className="crumb-divider">/</span><span>{t("conversation")}</span></div>
        <div className="chat-title-line">
          <h1 title={title}>{title}</h1>
        </div>
      </div>
      <div className="header-actions">
        <button className={`header-icon${terminalOpen ? " is-active" : ""}`} aria-label={t("terminal")} title={t("terminal")} aria-pressed={terminalOpen} onClick={onToggleTerminal}><SquareTerminal size={16} /></button>
        <button className="header-icon" aria-label={theme === "dark" ? t("toggleLight") : t("toggleDark")} title={theme === "dark" ? t("toggleLight") : t("toggleDark")} onClick={onToggleTheme}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</button>
        <button className="header-icon inspector-toggle" aria-label={inspectorOpen ? t("hideDetails") : t("showDetails")} onClick={onToggleInspector}>
          {inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          {!inspectorOpen && pendingPermissions > 0 && <span className="header-permission-badge" title={t("permissionBadge", { count: pendingPermissions })}>
            {pendingPermissions > 99 ? "99+" : pendingPermissions}
          </span>}
        </button>
      </div>
    </header>
  );
}
