import { Bot, Compass, FileCode2, Globe, SquareTerminal } from "lucide-react";
import { useI18n } from "../i18n";

interface Props {
  onOpenAgents: () => void;
  onOpenBrowser: () => void;
  onOpenFiles: () => void;
  onOpenTerminal: () => void;
}

/** The default inspector tab: a start page with the panels that can be opened. */
export function InspectorStart({ onOpenAgents, onOpenBrowser, onOpenFiles, onOpenTerminal }: Props) {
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
        <button type="button" className="inspector-start-card" onClick={onOpenBrowser}>
          <span className="inspector-start-icon"><Globe size={17} /></span>
          <span className="inspector-start-copy"><b>{t("browserTab")}</b><small>{t("startBrowserHint")}</small></span>
        </button>
        <button type="button" className="inspector-start-card" onClick={onOpenFiles}>
          <span className="inspector-start-icon"><FileCode2 size={17} /></span>
          <span className="inspector-start-copy"><b>{t("fileWorkbench")}</b><small>{t("startFilesHint")}</small></span>
        </button>
        <button type="button" className="inspector-start-card" onClick={onOpenTerminal}>
          <span className="inspector-start-icon"><SquareTerminal size={17} /></span>
          <span className="inspector-start-copy"><b>{t("terminal")}</b><small>{t("startTerminalHint")}</small></span>
        </button>
      </div>
    </div>
  );
}
