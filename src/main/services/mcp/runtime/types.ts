import type { AgentId } from "../../../../shared/contracts/agent";
import type { AgentChatMember } from "../../../../core/application/ports/AgentChatMember";

export type McpAgentInfo = AgentChatMember;

export interface McpQuestionInput {
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowCustom: boolean;
}

export interface McpAgentHandlers {
  listAgents(roomId: string, sourceAgentId: AgentId, registrationToken?: string): McpAgentInfo[] | Promise<McpAgentInfo[]>;
  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string, registrationToken?: string): Promise<{ messageId: string }>;
}
