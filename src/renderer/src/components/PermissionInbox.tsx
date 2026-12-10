import { ChevronDown, ShieldAlert, X } from "lucide-react";
import type { AgentConfiguration } from "@shared/contracts/agent";
import type { PermissionRequestEvent } from "@shared/contracts/events";
import { agentName } from "../model";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  requests: PermissionRequestEvent[];
  agents: AgentConfiguration[];
  onAnswer: (approvalId: string, optionId: string) => void;
  onClose: () => void;
}

/**
 * Approval inbox opened from the member rail badge. Harness-side approvals keep
 * the server's option names; VibeStudio's own file prompts are localized by kind.
 */
export function PermissionInbox({ open, requests, agents, onAnswer, onClose }: Props) {
  const { t } = useI18n();
  if (!open) return null;
  const optionLabel = (request: PermissionRequestEvent, option: PermissionRequestEvent["options"][number]): string => {
    if (request.source !== "client-fs") return option.name || option.optionId;
    if (option.kind === "allow_once") return t("allowOnce");
    if (option.kind === "allow_session") return t("allowForSession");
    if (option.kind?.startsWith("reject")) return t("rejectOnce");
    return option.name || option.optionId;
  };
  return (
    <div className="modal-backdrop permission-inbox-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="permission-inbox modal-panel" role="dialog" aria-modal="true" aria-labelledby="permission-inbox-title">
        <header className="modal-header">
          <div>
            <span className="eyebrow">{t("permissionInboxEyebrow")}</span>
            <h2 id="permission-inbox-title">{t("permissionInboxTitle", { count: requests.length })}</h2>
            <p>{t("permissionInboxHint")}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label={t("close")}><X size={16} /></button>
        </header>
        <div className="permission-inbox-body">
          {requests.length === 0 ? <p className="permission-inbox-empty">{t("permissionInboxEmpty")}</p> : requests.map((request) => {
            const detail = request.toolCall && Object.keys(request.toolCall).length ? JSON.stringify(request.toolCall, null, 2) : "";
            return <article className="permission-inbox-item" key={request.approvalId}>
              <header>
                <span className="permission-heading-icon"><ShieldAlert size={13} /></span>
                <span className={`permission-source ${request.source === "client-fs" ? "is-client" : request.source === "remote-command" ? "is-remote" : "is-harness"}`}>{t(request.source === "client-fs" ? "permissionSourceClientFs" : request.source === "remote-command" ? "permissionSourceRemoteCommand" : "permissionSourceHarnessTool")}</span>
                <small>{agentName(request.agentId, agents)}</small>
              </header>
              <h3>{request.title}</h3>
              <p className="permission-description">{request.description}</p>
              {detail && <details className="permission-detail-toggle">
                <summary>{t("viewDetails")}<ChevronDown size={12} /></summary>
                <pre className="permission-detail">{detail}</pre>
              </details>}
              <div className="permission-actions">
                {request.options.map((option, index) => <button key={option.optionId} className={index === 0 ? "primary-button" : "secondary-button"} onClick={() => onAnswer(request.approvalId, option.optionId)}>{optionLabel(request, option)}</button>)}
              </div>
            </article>;
          })}
        </div>
      </section>
    </div>
  );
}
