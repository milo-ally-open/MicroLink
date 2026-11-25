import { X } from "lucide-react";
import { useI18n } from "../i18n";

export interface InspectorTab {
  id: string;
  label: string;
  onClose?: () => void;
}

interface Props {
  active: string;
  tabs: InspectorTab[];
  onSelect: (id: string) => void;
}

/** The right inspector's tab strip: one full-height panel per tab. */
export function InspectorTabs({ active, tabs, onSelect }: Props) {
  const { t } = useI18n();
  return (
    <div className="inspector-tabs" role="tablist">
      {tabs.map((tab) => <div key={tab.id} className={`inspector-tab${active === tab.id ? " is-active" : ""}`}>
        <button
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          className="inspector-tab-label"
          onClick={() => onSelect(tab.id)}
        >{tab.label}</button>
        {tab.onClose && <button
          type="button"
          className="inspector-tab-close"
          aria-label={t("closeTab", { name: tab.label })}
          title={t("closeTab", { name: tab.label })}
          onClick={(event) => { event.stopPropagation(); tab.onClose?.(); }}
        ><X size={11} /></button>}
      </div>)}
    </div>
  );
}
