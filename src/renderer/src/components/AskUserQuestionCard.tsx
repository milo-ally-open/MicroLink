import { HelpCircle, Pencil, X } from "lucide-react";
import { useState } from "react";
import type { CoreEvent } from "@shared/contracts/events";
import type { AgentId } from "@shared/contracts/agent";
import { useI18n } from "../i18n";

type Request = Extract<CoreEvent, { type: "question_request" }>;

interface Props {
  questions: Request[];
  agents: { id: AgentId; name: string }[];
  onAnswer: (questionId: string, action: "accept" | "cancel", answer?: string) => void;
}

/**
 * An `ask_user_question` MCP call rendered inside the chat. The tool call is
 * waiting on this answer, so the Agent really is paused until the user decides.
 */
export function AskUserQuestionCard({ questions, agents, onAnswer }: Props) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  if (!questions.length) return null;

  const request = questions[0];
  const agentName = agents.find((agent) => agent.id === request.agentId)?.name ?? request.agentId;
  const customText = (custom[request.questionId] ?? "").trim();
  const answer = customText || selected[request.questionId] || "";
  const choose = (label: string) => {
    setSelected((old) => ({ ...old, [request.questionId]: label }));
    setCustom((old) => ({ ...old, [request.questionId]: "" }));
  };
  const submit = () => {
    if (answer) onAnswer(request.questionId, "accept", answer);
  };

  return <section className="question-card" aria-label={t("questionTitle")}>
    <header className="question-header">
      <span className="question-heading"><HelpCircle size={13} />{t("questionTitle")}</span>
      <button type="button" className="question-close" aria-label={t("cancel")} title={t("cancel")} onClick={() => onAnswer(request.questionId, "cancel")}><X size={13} /></button>
    </header>
    <div className="question-body">
      <div className="question-block">
        <small className="question-desc">{agentName}</small>
        <p className="question-text">{request.question}</p>
        {request.options.length > 0 && <div className="question-options" role="radiogroup" aria-label={request.question}>
          {request.options.map((option, index) => {
            const active = !customText && selected[request.questionId] === option.label;
            return <button
              key={option.label}
              type="button"
              role="radio"
              aria-checked={active}
              className={`question-option${active ? " is-selected" : ""}`}
              onClick={() => choose(option.label)}
            >
              <span className="question-option-index">{index + 1}</span>
              <span className="question-option-copy">
                <b>{option.label}</b>
                {option.description && <small>{option.description}</small>}
              </span>
            </button>;
          })}
        </div>}
        {request.allowCustom && <label className="question-note">
          <Pencil size={12} />
          <input
            type="text"
            placeholder={t("askCustomAnswer")}
            value={custom[request.questionId] ?? ""}
            onChange={(event) => {
              setCustom((old) => ({ ...old, [request.questionId]: event.target.value }));
              setSelected((old) => ({ ...old, [request.questionId]: "" }));
            }}
          />
        </label>}
      </div>
      {questions.length > 1 && <p className="question-pending">{t("formPendingCount", { count: questions.length - 1 })}</p>}
    </div>
    <footer className="question-footer">
      <button type="button" className="secondary-button" onClick={() => onAnswer(request.questionId, "cancel")}>{t("formSkip")}</button>
      <button type="button" className="primary-button" onClick={submit} disabled={!answer}>{t("send")}</button>
    </footer>
  </section>;
}
