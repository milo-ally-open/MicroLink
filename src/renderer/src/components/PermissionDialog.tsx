import { ChevronDown, ShieldAlert, X } from "lucide-react";
import type { PermissionRequestEvent } from "@shared/types";
import { useI18n } from "../i18n";

interface Props {
  request: PermissionRequestEvent | null;
  agentName: string;
  /** How many requests are queued, including this one. */
  pendingCount?: number;
  onAnswer: (optionId: string) => void;
}

/**
 * Floating, non-blocking approval card (same shape as the Harness's own
 * approval cards). The app stays usable while a request is pending.
 */
export function PermissionDialog({ request, agentName, pendingCount = 0, onAnswer }: Props) {
  const { t } = useI18n();
  if (!request) return null;
  const detail = request.toolCall && Object.keys(request.toolCall).length ? JSON.stringify(request.toolCall, null, 2) : "";
  const rejectOptionId = request.options.find((option) => option.kind?.startsWith("reject"))?.optionId ?? "cancelled";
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
    <div className="permission-toast" role="presentation">
      <section className="permission-card" role="alertdialog" aria-modal="false" aria-live="assertive" aria-labelledby="permission-title">
        <header className="permission-card-head">
          <span className="permission-heading-icon"><ShieldAlert size={14} /></span>
          <span className={`permission-source ${request.source === "client-fs" ? "is-client" : "is-harness"}`}>{t(request.source === "client-fs" ? "permissionSourceClientFs" : "permissionSourceHarnessTool")}</span>
          {pendingCount > 1 && <span className="permission-queue">{t("permissionQueueCount", { count: pendingCount })}</span>}
          <button className="icon-button permission-close" onClick={() => onAnswer(rejectOptionId)} aria-label={t("refuseClose")} title={t("refuseClose")}><X size={14} /></button>
        </header>
        <h2 id="permission-title">{request.title}</h2>
        <p className="permission-description">{request.description}</p>
        <p className="permission-agent">{t("permissionRequestedBy", { name: agentName })}</p>
        {detail && <details className="permission-detail-toggle">
          <summary>{t("viewDetails")}<ChevronDown size={12} /></summary>
          <pre className="permission-detail">{detail}</pre>
        </details>}
        <div className="permission-actions">
          {request.options.map((option, index) => <button key={option.optionId} className={index === 0 ? "primary-button" : "secondary-button"} onClick={() => onAnswer(option.optionId)}>{optionLabel(option)}</button>)}
        </div>
      </section>
    </div>
  );
}
