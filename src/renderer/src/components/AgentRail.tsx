import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Pencil, Plus, Settings2, Square, Trash2 } from "lucide-react";
import type { AgentId, RuntimeStatus } from "@shared/contracts/agent";
import type { HarnessId } from "@shared/contracts/harness";
import type { ProjectWorkspace } from "../model";
import { AgentBrandLogo } from "./AgentBrandLogo";
import { AgentAvatar } from "./AgentAvatar";
import { useI18n } from "../i18n";
import { WorkspaceTodoPanel } from "./workspace/WorkspaceTodoPanel";
import { isAgentRunning } from "../model";

interface Props {
  status: RuntimeStatus | null;
  roomId: string;
  selected: AgentId[];
  workspace: ProjectWorkspace | null;
  onToggleAgent: (id: AgentId) => void;
  onStopAgent: (id: AgentId) => void;
  onAddAgent: (harnessId: HarnessId) => void;
  onEditAgent: (id: AgentId) => void;
  onDeleteAgent: (id: AgentId) => void;
  onOpenHarnessSettings: (id: HarnessId) => void;
  pendingCounts: Record<AgentId, number>;
  onOpenPending: (agentId: AgentId) => void;
  todoRevision: number;
  onToast: (message: string) => void;
}

export function AgentRail({ status, roomId, selected, workspace, todoRevision, onToast, onToggleAgent, onStopAgent, onAddAgent, onEditAgent, onDeleteAgent, onOpenHarnessSettings, pendingCounts, onOpenPending }: Props) {
  const { t } = useI18n();
  const [collapsedHarnesses, setCollapsedHarnesses] = useState<Partial<Record<HarnessId, boolean>>>({});
  const [expandedAgents, setExpandedAgents] = useState<Record<AgentId, boolean>>({});
  const rosterIds = workspace?.memberAgentIds;
  const agents = (status?.agents ?? []).filter((agent) => !rosterIds || rosterIds.includes(agent.id));
  const harnesses = status?.harnesses ?? [];

  return (
    <aside className="agent-rail member-rail">
      <div className="trace-rail-heading"><div><span className="eyebrow">{t("workspaceMembers")}</span><h2>{t("membersList")}</h2></div></div>
      <p className="trace-rail-intro">{t("membersListIntro", { workspace: workspace?.name ?? t("workspaces") })}</p>
      <WorkspaceTodoPanel workspaceId={workspace?.id ?? null} revision={todoRevision} onToast={onToast} />
      <div className="member-harness-list">
        {harnesses.map((harness) => {
          const harnessId = harness.id;
          const instances = agents.filter((agent) => agent.harnessId === harnessId);
          const isOpen = !collapsedHarnesses[harnessId];
          return <section className="member-harness" key={harnessId}>
            <div className="member-harness-heading">
              <button type="button" className="member-harness-toggle" aria-expanded={isOpen} onClick={() => setCollapsedHarnesses((current) => ({ ...current, [harnessId]: !(current[harnessId] ?? false) }))}>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span className={`agent-avatar harness-avatar provider-${harnessId}`}><AgentBrandLogo harnessId={harnessId} name={harness.name} /></span>
                <span className="member-harness-copy"><b>{harness.name}</b><small>{t("agentInstanceCount", { count: instances.length })}</small></span>
              </button>
              <button type="button" className="member-action" aria-label={t("configureHarness", { name: harness.name })} title={t("configureHarness", { name: harness.name })} onClick={() => onOpenHarnessSettings(harnessId)}><Settings2 size={14} /></button>
              <button type="button" className="member-add" aria-label={t("addHarnessAgent", { name: harness.name })} title={t("addHarnessAgent", { name: harness.name })} onClick={() => onAddAgent(harnessId)}><Plus size={15} /></button>
            </div>
            {isOpen && <div className="member-agent-list">
              {instances.map((agent) => {
                const expanded = expandedAgents[agent.id] ?? false;
                const sessions = status?.live[agent.id]?.sessions ?? [];
                // This rail represents the Agent instance, not only the selected
                // conversation. A busy turn in another room must still light it.
                const isRunning = isAgentRunning(status, agent.id);
                const isBusyInRoom = sessions.some((session) => session.roomId === roomId && session.status === "busy");
                const pendingCount = pendingCounts[agent.id] ?? 0;
                return <section className={`member-agent${expanded ? " is-open" : ""}${pendingCount > 0 ? " has-permission" : ""}`} key={agent.id}>
                  <div className="member-agent-row">
                    <button type="button" className="member-agent-expand" aria-label={expanded ? t("collapseMember", { name: agent.name }) : t("expandMember", { name: agent.name })} aria-expanded={expanded} onClick={() => setExpandedAgents((current) => ({ ...current, [agent.id]: !current[agent.id] }))}>
                      {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    </button>
                    <span className="member-avatar-wrap">
                      <AgentAvatar agent={agent} />
                      {isRunning && <span className="member-runtime-indicator" role="status" aria-label={t("agentRunning", { name: agent.name })} title={t("agentRunning", { name: agent.name })} />}
                      {pendingCount > 0 && <button key={`${agent.id}-${pendingCount}`} type="button" className="member-permission-badge" onClick={() => onOpenPending(agent.id)} aria-label={t("attentionBadge", { count: pendingCount })} title={t("attentionBadge", { count: pendingCount })}>{pendingCount > 99 ? "99+" : pendingCount}</button>}
                    </span>
                    <button type="button" className="member-agent-summary" onClick={() => setExpandedAgents((current) => ({ ...current, [agent.id]: !current[agent.id] }))}>
                      <b>{agent.name}</b>
                      <small>{agent.role}</small>
                    </button>
                    <button type="button" className="member-action" title={t("editNamedAgent", { name: agent.name })} aria-label={t("editNamedAgent", { name: agent.name })} onClick={() => onEditAgent(agent.id)}><Pencil size={12} /></button>
                    <button type="button" className="member-action member-delete" title={t("deleteNamedAgent", { name: agent.name })} aria-label={t("deleteAgentAria", { name: agent.name })} onClick={() => onDeleteAgent(agent.id)}><Trash2 size={12} /></button>
                    {isBusyInRoom && <button type="button" className="member-stop" title={t("stopNamedAgent", { name: agent.name })} aria-label={t("stopAgentTask", { name: agent.name })} onClick={() => onStopAgent(agent.id)}><Square size={11} fill="currentColor" /></button>}
                    <button type="button" className={`member-select${selected.includes(agent.id) ? " is-selected" : ""}`} title={selected.includes(agent.id) ? t("selectedThisTurn") : t("addThisTurn")} aria-label={t(selected.includes(agent.id) ? "removeFromTurn" : "joinTurn", { name: agent.name })} aria-pressed={selected.includes(agent.id)} disabled={!agent.configured} onClick={() => onToggleAgent(agent.id)}><span>{selected.includes(agent.id) && <Check size={11} />}</span></button>
                  </div>
                  {expanded && <div className="member-agent-details">
                    {agent.description && <p>{agent.description}</p>}
                    {!agent.configured && agent.setupHint && <p className="member-setup-hint">{agent.setupHint}</p>}
                  </div>}
                </section>;
              })}
              {!instances.length && <p className="member-empty">{t("workspaceMembersEmpty")}</p>}
            </div>}
          </section>;
        })}
      </div>
    </aside>
  );
}
