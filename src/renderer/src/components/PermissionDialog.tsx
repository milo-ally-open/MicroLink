import { ShieldAlert, X } from "lucide-react";
import type { PermissionRequestEvent } from "@shared/types";
import { useI18n } from "../i18n";

interface Props {
  request: PermissionRequestEvent | null;
  agentName: string;
  onAnswer: (optionId: string) => void;
}

export function PermissionDialog({ request, agentName, onAnswer }: Props) {
  const { t } = useI18n();
  if (!request) return null;
  const detail = request.toolCall && Object.keys(request.toolCall).length ? JSON.stringify(request.toolCall, null, 2) : "";
  return (
    <div className="modal-backdrop permission-backdrop">
      <section className="permission-dialog modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="permission-title">
        <header className="modal-header"><div className="permission-heading-icon"><ShieldAlert size={18} /></div><button className="icon-button" onClick={() => onAnswer(request.options.find((option) => option.kind?.startsWith("reject"))?.optionId ?? "cancelled")} aria-label={t("refuseClose")}><X size={16} /></button></header>
        <span className="eyebrow">{t("permissionEyebrow")}</span>
        <h2 id="permission-title">{request.title}</h2>
        <p className="permission-description">{request.description}</p>
        <p className="permission-agent">{t("permissionRequestedBy", { name: agentName })}</p>
        {detail && <pre className="permission-detail">{detail}</pre>}
        <div className="permission-actions">{request.options.map((option, index) => <button key={option.optionId} className={index === 0 ? "primary-button" : "secondary-button"} onClick={() => onAnswer(option.optionId)}>{option.name || option.optionId}</button>)}</div>
      </section>
    </div>
  );
}
