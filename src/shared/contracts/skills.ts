import type { AgentId } from "./agent";

/** Public metadata only; file paths and Skill instructions stay in Core. */
export interface AgentSkillDescriptor {
  id: string;
  agentId: AgentId;
  harnessId: string;
  name: string;
  description: string;
  contentHash: string;
  source: "user" | "workspace";
}

export interface AgentSkillSelection { id: string; contentHash: string }
export type AgentSkillSelections = Partial<Record<AgentId, AgentSkillSelection[]>>;
