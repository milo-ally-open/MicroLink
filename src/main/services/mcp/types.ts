import type { AgentId } from "../../../shared/types";

export interface McpAgentInfo {
  id: AgentId;
  name: string;
  status: string;
}

export interface McpQuestionInput {
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowCustom: boolean;
}

export interface McpAgentHandlers {
  listAgents(roomId: string, sourceAgentId: AgentId): McpAgentInfo[];
  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): Promise<{ messageId: string }>;
}
