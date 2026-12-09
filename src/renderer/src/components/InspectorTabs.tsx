import { Bot, Compass, FileCode2, FolderOpen, Globe, Plus, Puzzle, Sparkles, SquareTerminal, X } from "lucide-react";
import { useI18n } from "../i18n";
import type { PluginIconId } from "@shared/contracts/plugins";

export interface InspectorTab {
  id: string;
  label: string;
  kind: "start" | "agents" | "browser" | "files" | "terminal" | "plugin";
  icon?: PluginIconId;
  onClose?: () => void;
}

interface Props {
  active: string;
  tabs: InspectorTab[];
  onSelect: (id: string) => void;
  onNewTab: () => void;
  /** Pending counts per tab id; rendered as a red bubble like the agent avatar. */
  badges?: Record<string, number>;
}

/** The right inspector's tab strip: one full-height panel per tab. */
export function InspectorTabs({ active, tabs, onSelect, onNewTab, badges = {} }: Props) {
  const { t } = useI18n();
  return (
    <div className="inspector-tabs" role="tablist">
      {tabs.map((tab) => <div key={tab.id} className={`inspector-tab${active === tab.id ? " is-active" : ""}`}>
        {tab.kind === "plugin"
          ? <PluginIcon icon={tab.icon ?? "puzzle"} />
          : tab.kind === "files"
          ? <FileCode2 size={12} className="inspector-tab-icon" />
          : tab.kind === "terminal"
          ? <SquareTerminal size={12} className="inspector-tab-icon" />
          : tab.kind === "browser"
            ? <Globe size={12} className="inspector-tab-icon" />
          : tab.kind === "agents"
            ? <Bot size={12} className="inspector-tab-icon" />
            : <Compass size={12} className="inspector-tab-icon" />}
        <button
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className="inspector-tab-label"
          onClick={() => onSelect(tab.id)}
        >{tab.label}</button>
        {(badges[tab.id] ?? 0) > 0 && <span className="inspector-tab-badge" title={t("permissionBadge", { count: badges[tab.id] })}>
          {badges[tab.id] > 99 ? "99+" : badges[tab.id]}
        </span>}
        {tab.onClose && <button
          type="button"
          className="inspector-tab-close"
          aria-label={t("closeTab", { name: tab.label })}
          title={t("closeTab", { name: tab.label })}
          onClick={(event) => { event.stopPropagation(); tab.onClose?.(); }}
        ><X size={11} /></button>}
      </div>)}
      <button type="button" className="inspector-tab-new" aria-label={t("newBrowserTab")} title={t("newBrowserTab")} onClick={onNewTab}>
        <Plus size={14} />
      </button>
    </div>
  );
}

function PluginIcon({ icon }: { icon: PluginIconId }) {
  const Icon = icon === "globe" ? Globe : icon === "folder" ? FolderOpen : icon === "terminal" ? SquareTerminal : icon === "sparkles" ? Sparkles : icon === "file" ? FileCode2 : Puzzle;
  return <Icon size={12} className="inspector-tab-icon" />;
}
