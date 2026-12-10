import type { AgentId } from "./agent";

/** Public metadata only; file paths and Skill instructions stay in Core. */
export interface AgentSkillDescriptor {
  id: string;
  agentId: AgentId;
  harnessId: string;
  name: string;
  description: string;
  contentHash: string;
  source: "user" | "workspace" | "plugin" | "vibestudio-plugin" | "provider";
  /** Human-readable origin. Plugin/provider names are kept in their native language. */
  sourceName?: string;
  /** Stable plugin/provider identity, separate from the displayed Skill name. */
  sourceId?: string;
  sourceVersion?: string;
}

export interface AgentSkillSelection { id: string; contentHash: string }
export type AgentSkillSelections = Partial<Record<AgentId, AgentSkillSelection[]>>;
