import type { AgentId, AgentPermissionProfile } from "../../../shared/contracts/agent";

/** Current permission policy for an Agent, resolved again for each MCP call. */
export interface McpAgentPolicyPort {
  getPermissionProfile(agentId: AgentId): (AgentPermissionProfile & { harnessProfile: string; codexMode?: string }) | null;
}
