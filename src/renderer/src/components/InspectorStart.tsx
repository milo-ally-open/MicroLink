import { Bot, Compass, FileCode2, FolderOpen, Globe, Puzzle, Sparkles } from "lucide-react";
import { useI18n } from "../i18n";
import type { PluginDescriptor } from "@shared/contracts/plugins";

interface Props {
  onOpenAgents: () => void;
  onOpenFiles: () => void;
  plugins: PluginDescriptor[];
  onOpenPlugin: (pluginId: string, panelId: string) => void;
}

/** The default inspector tab: a start page with the panels that can be opened. */
export function InspectorStart({ onOpenAgents, onOpenFiles, plugins, onOpenPlugin }: Props) {
  const { t } = useI18n();
  return (
    <div className="inspector-start">
      <div className="inspector-start-head">
        <span className="inspector-start-mark"><Compass size={26} /></span>
        <h2>{t("startTab")}</h2>
        <p>{t("startHint")}</p>
      </div>
      <div className="inspector-start-cards">
        <button type="button" className="inspector-start-card" onClick={onOpenAgents}>
          <span className="inspector-start-icon"><Bot size={17} /></span>
          <span className="inspector-start-copy"><b>{t("agentsTab")}</b><small>{t("startAgentsHint")}</small></span>
        </button>
        <button type="button" className="inspector-start-card" onClick={onOpenFiles}>
          <span className="inspector-start-icon"><FileCode2 size={17} /></span>
          <span className="inspector-start-copy"><b>{t("fileWorkbench")}</b><small>{t("startFilesHint")}</small></span>
        </button>
        {plugins.filter((plugin) => plugin.enabled && plugin.status === "running").flatMap((plugin) => plugin.panels.map((panel) => {
          const Icon = panel.icon === "globe" ? Globe : panel.icon === "folder" ? FolderOpen : panel.icon === "sparkles" ? Sparkles : panel.icon === "file" ? FileCode2 : Puzzle;
          return <button key={`${plugin.id}/${panel.id}`} type="button" className="inspector-start-card" onClick={() => onOpenPlugin(plugin.id, panel.id)}>
            <span className="inspector-start-icon"><Icon size={17} /></span>
            <span className="inspector-start-copy"><b>{panel.title}</b><small>{panel.description || plugin.description}</small></span>
          </button>;
        }))}
      </div>
    </div>
  );
}
