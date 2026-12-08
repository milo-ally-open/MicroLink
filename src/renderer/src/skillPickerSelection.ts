import type { AgentSkillSelection } from "@shared/contracts/skills";

export function addAgentSkillSelection(
  selections: Record<string, AgentSkillSelection[]>,
  agentId: string,
  selection: AgentSkillSelection
): Record<string, AgentSkillSelection[]> {
  const current = selections[agentId] ?? [];
  if (current.some((entry) => entry.id === selection.id)) return selections;
  return { ...selections, [agentId]: [...current, selection] };
}

export function removeAgentSkillSelection(
  selections: Record<string, AgentSkillSelection[]>,
  agentId: string,
  skillId: string
): Record<string, AgentSkillSelection[]> {
  const remaining = (selections[agentId] ?? []).filter((selection) => selection.id !== skillId);
  const next = { ...selections };
  if (remaining.length) next[agentId] = remaining;
  else delete next[agentId];
  return next;
}
