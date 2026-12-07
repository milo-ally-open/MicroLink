import type { AgentId } from "../../../shared/contracts/agent";

export interface McpAuditRecord {
  startedAt: number;
  durationMs: number;
  sourceAgentId: AgentId;
  roomId: string;
  workspaceId: string;
  toolId: string;
  outcome: "succeeded" | "failed";
  errorCode?: string;
}

/** Persists metadata for MCP requests without storing user or Agent content. */
export interface McpAuditPort {
  write(record: McpAuditRecord): Promise<void>;
  flush?(): Promise<void>;
}
