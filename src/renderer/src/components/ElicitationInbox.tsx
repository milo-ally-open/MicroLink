import { useState } from "react";
import type { AcpEvent, AgentId } from "@shared/types";
import { useI18n } from "../i18n";

type Request = Extract<AcpEvent, { type: "elicitation_request" }>;
type Answer = "accept" | "cancel";
type Field = {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: unknown[];
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
};

interface Props {
  requests: Request[];
  agents: { id: AgentId; name: string }[];
  onAnswer: (id: string, action: Answer, content?: Record<string, unknown>) => void;
}

/**
 * A Harness may ask a structured question through ACP `elicitation/create`. The
 * answer stays in the room it belongs to; the panel shows one request at a time.
 */
export function ElicitationInbox({ requests, agents, onAnswer }: Props) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, Record<string, unknown>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!requests.length) return null;

  const request = requests[0];
  const properties = (request.requestedSchema?.properties ?? {}) as Record<string, Field>;
  const required = Array.isArray(request.requestedSchema?.required) ? request.requestedSchema.required as string[] : [];
  const agentName = agents.find((agent) => agent.id === request.agentId)?.name ?? request.agentId;
  const answer = values[request.requestId] ?? {};

  const update = (key: string, value: unknown) => {
    setValues((old) => ({ ...old, [request.requestId]: { ...answer, [key]: value } }));
  };

  const submit = () => {
    const invalid = Object.entries(properties).find(([key, field]) => {
      const value = answer[key];
      if (required.includes(key) && (value === undefined || value === "")) return true;
      if (value === undefined || value === "") return false;
      if (field.type === "number" || field.type === "integer") {
        const number = Number(value);
        if (!Number.isFinite(number)) return true;
        if (field.type === "integer" && !Number.isInteger(number)) return true;
        if (field.minimum != null && number < field.minimum) return true;
        if (field.maximum != null && number > field.maximum) return true;
        return false;
      }
      if (field.type === "string") {
        const text = String(value);
        if (field.minLength != null && text.length < field.minLength) return true;
        if (field.maxLength != null && text.length > field.maxLength) return true;
        if (field.pattern) {
          try { if (!new RegExp(field.pattern).test(text)) return true; } catch { /* an invalid pattern is the Harness's problem */ }
        }
      }
      return false;
    });
    if (invalid) {
      const [key] = invalid;
      const title = properties[key]?.title?.trim() || key;
      setErrors((old) => ({ ...old, [request.requestId]: `${title}：${t("invalidFormAnswer")}` }));
      return;
    }
    const content = Object.fromEntries(Object.entries(answer)
      .filter(([, value]) => value !== "" && value !== undefined)
      .map(([key, value]) => [key, properties[key]?.type === "number" || properties[key]?.type === "integer" ? Number(value) : value]));
    onAnswer(request.requestId, "accept", content);
    setValues((old) => {
      const next = { ...old };
      delete next[request.requestId];
      return next;
    });
  };

  return <div className="modal-backdrop elicitation-backdrop" role="presentation">
    <section className="modal-panel elicitation-panel" role="dialog" aria-modal="true" aria-labelledby="elicitation-title">
      <header className="modal-header">
        <div>
          <span className="eyebrow">{agentName}</span>
          <h2 id="elicitation-title">{t("formRequestTitle", { name: agentName })}</h2>
          {request.message && <p>{request.message}</p>}
        </div>
      </header>
      <div className="elicitation-fields">
        {Object.entries(properties).map(([key, field]) => {
          const label = typeof field.title === "string" && field.title.trim() ? field.title : key;
          const value = answer[key];
          return <label key={key} className="elicitation-field">
            <span className="elicitation-label">{label}{required.includes(key) && <b> *</b>}</span>
            {field.description && <small>{field.description}</small>}
            {field.type === "boolean"
              ? <input type="checkbox" checked={Boolean(value)} onChange={(event) => update(key, event.target.checked)} />
              : Array.isArray(field.enum)
                ? <select value={String(value ?? "")} onChange={(event) => update(key, event.target.value)}>
                  <option value="">—</option>
                  {field.enum.map((option) => <option key={String(option)} value={String(option)}>{String(option)}</option>)}
                </select>
                : <input
                  type={field.type === "number" || field.type === "integer" ? "number" : field.format === "date" ? "date" : "text"}
                  min={field.minimum}
                  max={field.maximum}
                  minLength={field.minLength}
                  maxLength={field.maxLength}
                  placeholder={field.default == null ? "" : String(field.default)}
                  value={String(value ?? "")}
                  onChange={(event) => update(key, event.target.value)}
                />}
          </label>;
        })}
        {errors[request.requestId] && <p className="elicitation-error" role="alert">{errors[request.requestId]}</p>}
      </div>
      <footer className="elicitation-footer">
        <button type="button" className="secondary-button" onClick={() => onAnswer(request.requestId, "cancel")}>{t("cancel")}</button>
        <button type="button" className="primary-button" onClick={submit}>{t("submit")}</button>
      </footer>
      {requests.length > 1 && <p className="elicitation-pending">{t("formPendingCount", { count: requests.length - 1 })}</p>}
    </section>
  </div>;
}
