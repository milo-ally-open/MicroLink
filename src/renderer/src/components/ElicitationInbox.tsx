import { Pencil } from "lucide-react";
import { useState } from "react";
import type { AcpEvent, AgentId } from "@shared/types";
import { useI18n } from "../i18n";

type Request = Extract<AcpEvent, { type: "elicitation_request" }>;
type Answer = "accept" | "cancel";
type Choice = { const?: unknown; title?: unknown; description?: unknown; enum?: unknown[] };
type Field = {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: unknown[];
  oneOf?: Choice[];
  anyOf?: Choice[];
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  _meta?: { codex?: { role?: string; isSecret?: boolean; questionId?: string } };
};

interface Props {
  requests: Request[];
  agents: { id: AgentId; name: string }[];
  onAnswer: (id: string, action: Answer, content?: Record<string, unknown>) => void;
}

/** Codex marks the free-text companion of a choice question with this role. */
function isNoteField(key: string, field: Field): boolean {
  return field._meta?.codex?.role === "user_note" || key.endsWith("_note");
}

/** Options arrive either as `enum` or as `oneOf`/`anyOf` entries with a title. */
function choicesOf(field: Field): Choice[] | null {
  if (Array.isArray(field.oneOf)) return field.oneOf;
  if (Array.isArray(field.anyOf)) return field.anyOf;
  if (Array.isArray(field.enum)) return field.enum.map((value) => ({ const: value, title: value }));
  return null;
}

/**
 * A Harness may ask a structured question through ACP `elicitation/create`. The
 * answer stays in the room it belongs to; the panel shows one request at a time.
 * Choice questions render as numbered options plus the free-text companion Codex
 * adds for "none of the above".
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
  const noteFields = Object.entries(properties).filter(([key, field]) => isNoteField(key, field));
  const questionFields = Object.entries(properties).filter(([key, field]) => !isNoteField(key, field));

  const update = (key: string, value: unknown) => {
    setValues((old) => ({ ...old, [request.requestId]: { ...answer, [key]: value } }));
  };

  const submit = () => {
    const invalid = Object.entries(properties).find(([key, field]) => {
      const value = answer[key];
      if (isNoteField(key, field)) return false;
      // A typed custom answer satisfies the question even without a chosen option;
      // Codex treats the note alone as the reply.
      const hasNote = noteFields.some(([noteKey, noteField]) =>
        (noteField._meta?.codex?.questionId === key || noteKey === `${key}_note`) && String(answer[noteKey] ?? "").trim());
      if (required.includes(key) && (value === undefined || value === "")) return !hasNote;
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

  const genericMessage = request.message === "Codex needs your input to continue.";

  return <div className="modal-backdrop elicitation-backdrop" role="presentation">
    <section className="modal-panel elicitation-panel" role="dialog" aria-modal="true" aria-labelledby="elicitation-title">
      <header className="modal-header">
        <div>
          <span className="eyebrow">{agentName}</span>
          <h2 id="elicitation-title">{t("formRequestTitle", { name: agentName })}</h2>
          {request.message && !genericMessage && <p>{request.message}</p>}
        </div>
      </header>
      <div className="elicitation-fields">
        {questionFields.map(([key, field]) => {
          const label = typeof field.title === "string" && field.title.trim() ? field.title : key;
          const value = answer[key];
          const choices = choicesOf(field);
          return <div key={key} className="elicitation-field">
            <span className="elicitation-label">{label}{required.includes(key) && <b> *</b>}</span>
            {field.description && <small>{field.description}</small>}
            {choices
              ? <div className="elicitation-options" role="radiogroup" aria-label={label}>
                {choices.map((choice, index) => {
                  const optionValue = String(choice.const ?? choice.title ?? "");
                  const selected = String(value ?? "") === optionValue;
                  return <button
                    key={optionValue || index}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`elicitation-option${selected ? " is-selected" : ""}`}
                    onClick={() => update(key, optionValue)}
                  >
                    <span className="elicitation-option-index">{index + 1}</span>
                    <span className="elicitation-option-copy">
                      <b>{String(choice.title ?? optionValue)}</b>
                      {typeof choice.description === "string" && choice.description && <small>{choice.description}</small>}
                    </span>
                  </button>;
                })}
              </div>
              : field.type === "boolean"
                ? <input type="checkbox" checked={Boolean(value)} onChange={(event) => update(key, event.target.checked)} />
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
          </div>;
        })}
        {noteFields.map(([key]) => <label key={key} className="elicitation-note">
          <Pencil size={12} />
          <input
            type="text"
            placeholder={t("elicitationCustomAnswer")}
            value={String(answer[key] ?? "")}
            onChange={(event) => update(key, event.target.value)}
          />
        </label>)}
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
