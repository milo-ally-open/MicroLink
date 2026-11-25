import { useState } from "react";
import { ChevronDown, Pencil, Plus, Settings2, Trash2, UsersRound, X } from "lucide-react";
import type { AgentConfiguration, HarnessConfiguration, HarnessId } from "@shared/types";
import { AgentAvatar } from "./AgentAvatar";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { useI18n } from "../i18n";

interface Props {
  open: boolean;
  agents: AgentConfiguration[];
  harnesses: HarnessConfiguration[];
  ready: boolean;
  onClose: () => void;
  onCreate: (harnessId: HarnessId) => void;
  onEdit: (agentId: string) => void;
  onDelete: (agentId: string) => void;
  onOpenHarnessSettings: (harnessId: HarnessId) => void;
  onAddHarness: () => void;
}

export function RecruitMembersDialog({ open, agents, harnesses, ready, onClose, onCreate, onEdit, onDelete, onOpenHarnessSettings, onAddHarness }: Props) {
  const { t } = useI18n();
  const [requestedHarnessId, setHarnessId] = useState<HarnessId>("");
  if (!open) return null;

  const harness = harnesses.find((candidate) => candidate.id === requestedHarnessId) ?? harnesses[0] ?? null;
  const members = harness ? agents.filter((agent) => agent.harnessId === harness.id) : [];

  return (
    <div className="modal-backdrop recruit-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="recruit-dialog modal-panel" role="dialog" aria-modal="true" aria-labelledby="recruit-title">
        <header className="modal-header recruit-header">
          <div><span className="eyebrow">{t("recruitEyebrow")}</span><h2 id="recruit-title">{t("recruitTitle")}</h2><p>{t("recruitDescription")}</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t("close")}><X size={17} /></button>
        </header>
        <div className="recruit-body">
          <div className="recruit-harness-picker" role="group" aria-label={t("chooseHarness")}>
            {harnesses.map((candidate) => {
              const count = agents.filter((agent) => agent.harnessId === candidate.id).length;
              return <button key={candidate.id} type="button" aria-pressed={harness?.id === candidate.id} className={`recruit-harness-option${harness?.id === candidate.id ? " is-selected" : ""}`} onClick={() => setHarnessId(candidate.id)}>
                <span className={`recruit-harness-logo provider-${candidate.id}`}><AgentBrandLogo harnessId={candidate.id} name={candidate.name} /></span>
                <span><b>{candidate.name}</b><small>{t("agentInstanceCount", { count })}</small></span>
              </button>;
            })}
            <button type="button" className="recruit-harness-option recruit-harness-add" onClick={onAddHarness}>
              <span className="recruit-harness-logo"><Plus size={16} /></span>
              <span><b>{t("harnessAdd")}</b><small>{t("harnessCustomHint")}</small></span>
            </button>
          </div>

          <div className="recruit-members-heading">
            <div><span className={`recruit-harness-logo provider-${harness?.id ?? ""}`}><AgentBrandLogo harnessId={harness?.id ?? ""} name={harness?.name} /></span><span><b>{harness?.name ?? t("chooseHarness")}</b><small>{t("recruitMemberCount", { count: members.length })}</small></span></div>
            <div>
              <button type="button" className="icon-button" disabled={!harness} aria-label={t("configureHarness", { name: harness?.name ?? "" })} title={t("configureHarness", { name: harness?.name ?? "" })} onClick={() => { if (harness) onOpenHarnessSettings(harness.id); }}><Settings2 size={15} /></button>
              <button type="button" className="primary-button" disabled={!ready || !harness} onClick={() => { if (harness) onCreate(harness.id); }}><Plus size={14} />{t("recruitAddMember")}</button>
            </div>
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
