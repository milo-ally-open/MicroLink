import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import type { PluginMcpToolDefinition } from "../../../shared/contracts/plugins";

/** MCP connection descriptor passed to an ACP session as its available tools. */
export interface AgentToolServerRegistration {
  mcpServers: Array<{
    name: string;
    type: "http";
    url: string;
    headers: Array<{ name: string; value: string }>;
  }>;
  updateTools?(enabledTools: readonly string[]): Promise<void>;
  updatePluginTools?(pluginTools: readonly PluginMcpToolDefinition[]): Promise<void>;
  dispose(): void;
}

/** ACP session boundary for attaching and removing an Agent's application tools. */
export interface AgentToolServerPort {
  getStatus(): { running: boolean; endpoint: string | null; registrations: Array<{ roomId: string; agentId: AgentId }> };
  start(): Promise<string>;
  registerAgent(roomId: string, workspaceId: string, agentId: AgentId, enabledTools?: readonly string[], language?: AppLanguage, pluginTools?: readonly PluginMcpToolDefinition[]): Promise<AgentToolServerRegistration>;
  dispose(): Promise<void> | void;
}
