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
  // MicroLink's own file prompts are localized from the option kind; Harness
  // options keep the names the server sent.
  const optionLabel = (option: PermissionRequestEvent["options"][number]): string => {
    if (request.source !== "client-fs") return option.name || option.optionId;
    if (option.kind === "allow_once") return t("allowOnce");
    if (option.kind === "allow_session") return t("allowForSession");
    if (option.kind?.startsWith("reject")) return t("rejectOnce");
    return option.name || option.optionId;
  };
  return (
    <div className="modal-backdrop permission-backdrop">
      <section className="permission-dialog modal-panel" role="alertdialog" aria-modal="true" aria-labelledby="permission-title">
        <header className="modal-header"><div className="permission-heading-icon"><ShieldAlert size={18} /></div><button className="icon-button" onClick={() => onAnswer(request.options.find((option) => option.kind?.startsWith("reject"))?.optionId ?? "cancelled")} aria-label={t("refuseClose")}><X size={16} /></button></header>
        <span className="eyebrow">{t("permissionEyebrow")}</span>
        <span className={`permission-source ${request.source === "client-fs" ? "is-client" : "is-harness"}`}>{t(request.source === "client-fs" ? "permissionSourceClientFs" : "permissionSourceHarnessTool")}</span>
        <h2 id="permission-title">{request.title}</h2>
        <p className="permission-description">{request.description}</p>
        <p className="permission-agent">{t("permissionRequestedBy", { name: agentName })}</p>
        {detail && <pre className="permission-detail">{detail}</pre>}
        <div className="permission-actions">{request.options.map((option, index) => <button key={option.optionId} className={index === 0 ? "primary-button" : "secondary-button"} onClick={() => onAnswer(option.optionId)}>{optionLabel(option)}</button>)}</div>
      </section>
    </div>
  );
}
