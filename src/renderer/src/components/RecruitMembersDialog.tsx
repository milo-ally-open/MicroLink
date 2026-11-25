import { useState } from "react";
import { ChevronDown, Pencil, Plus, Trash2, UsersRound, X } from "lucide-react";
import type { AgentConfiguration, HarnessId } from "@shared/types";
import { HARNESS_NAME } from "../model";
import { AgentAvatar } from "./AgentAvatar";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  agents: AgentConfiguration[];
  ready: boolean;
  onClose: () => void;
  onCreate: (harnessId: HarnessId) => void;
  onEdit: (agentId: string) => void;
  onDelete: (agentId: string) => void;
}

const HARNESS_IDS: HarnessId[] = ["codex", "deepseek"];

export function RecruitMembersDialog({ open, agents, ready, onClose, onCreate, onEdit, onDelete }: Props) {
  const { t } = useI18n();
  const [harnessId, setHarnessId] = useState<HarnessId>("codex");
  if (!open) return null;

  const members = agents.filter((agent) => agent.harnessId === harnessId);

  return (
    <div className="modal-backdrop recruit-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="recruit-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="recruit-title">
        <header className="modal-header recruit-header">
          <div><span className="eyebrow">{t("recruitEyebrow")}</span><h2 id="recruit-title">{t("recruitTitle")}</h2><p>{t("recruitDescription")}</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button>
        </header>
        <div className="recruit-body">
          <div className="recruit-harness-picker" role="group" aria-label={t("chooseHarness")}>
            {HARNESS_IDS.map((id) => {
              const count = agents.filter((agent) => agent.harnessId === id).length;
              return <button key={id} type="button" aria-pressed={harnessId === id} className={`recruit-harness-option${harnessId === id ? " is-selected" : ""}`} onClick={() => setHarnessId(id)}>
                <span className={`recruit-harness-logo provider-${id}`}><AgentBrandLogo harnessId={id} /></span>
                <span><b>{HARNESS_NAME[id]}</b><small>{t("agentInstanceCount", { count })}</small></span>
              </button>;
            })}
          </div>

          <div className="recruit-members-heading">
            <div><span className={`recruit-harness-logo provider-${harnessId}`}><AgentBrandLogo harnessId={harnessId} /></span><span><b>{HARNESS_NAME[harnessId]}</b><small>{t("recruitMemberCount", { count: members.length })}</small></span></div>
            <button type="button" className="primary-button" disabled={!ready} onClick={() => onCreate(harnessId)}><Plus size={14} />{t("recruitAddMember")}</button>
          </div>

          {!ready ? <div className="recruit-empty"><span className="button-spinner" />{t("loadingAgents")}</div> : members.length ? <div className="recruit-member-list">
            {members.map((agent) => <details className="recruit-member" key={agent.id}>
              <summary>
                <ChevronDown className="recruit-member-chevron" size={14} />
                <AgentAvatar agent={agent} className="agent-avatar recruit-member-avatar" />
                <span className="recruit-member-title"><b>{agent.name}</b><small>{agent.role}</small></span>
                <span className={`config-state ${agent.configured ? "ready" : "not-ready"}`}><i className="status-led" />{agent.configured ? t("configured") : t("unconfigured")}</span>
              </summary>
              <div className="recruit-member-details">
                <p>{agent.description || t("noAgentDescription")}</p>
                <dl><dt>{t("model")}</dt><dd>{agent.model || t("useDefaultModel")}</dd></dl>
                <details className="recruit-prompt-preview"><summary>{t("instructions")}</summary><pre>{agent.instructions || t("noAgentInstructions")}</pre></details>
                <div className="recruit-member-actions">
                  <button type="button" className="secondary-button" onClick={() => onEdit(agent.id)}><Pencil size={13} />{t("edit")}</button>
                  <button type="button" className="secondary-button recruit-delete-button" onClick={() => onDelete(agent.id)}><Trash2 size={13} />{t("delete")}</button>
                </div>
              </div>
            </details>)}
          </div> : <div className="recruit-empty"><UsersRound size={21} /><span>{t("recruitEmpty")}</span></div>}
        </div>
        <footer className="modal-footer recruit-footer"><span>{t("recruitFooter")}</span><button type="button" className="secondary-button" onClick={onClose}>{t("close")}</button></footer>
      </section>
    </div>
  );
}
