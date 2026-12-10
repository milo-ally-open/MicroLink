import type { McpServer } from "@modelcontextprotocol/server";
import type { AgentId } from "../../../../../shared/contracts/agent";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../../../shared/agentPromptI18n.ts";
import type { McpAgentHandlers } from "../../runtime/types";
import type { McpWorkspaceService, WorkspaceMcpContext } from "../../runtime/McpWorkspaceService.ts";
import { DEFAULT_WORKSPACE_MCP_TOOLS } from "../../../../../shared/workspaceMcpTools.ts";
import { workspaceMcpInputSchemas } from "../../runtime/McpToolSchemas.ts";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";

/** Tools exposed by VibeStudio's own MCP server. */
export const DEFAULT_MCP_TOOLS = DEFAULT_WORKSPACE_MCP_TOOLS;

/**
 * Agent-to-agent collaboration tools: listing the participants of a room and
 * sending a directed message to one of them.
 */
export class McpCommunicationService {
  private readonly handlers: McpAgentHandlers;

  constructor(handlers: McpAgentHandlers) {
    this.handlers = handlers;
  }

  registerTools(server: McpServer, context: WorkspaceMcpContext, _enabledTools: readonly string[], operations: McpWorkspaceService): Map<string, RegisteredMcpTool> {
    const { roomId, agentId } = context;
    const prompts = getAgentPromptMessages(context.language).tools;
    const tools = new Map<string, RegisteredMcpTool>();
    tools.set("list_agents", server.registerTool("list_agents", {
      description: prompts.listAgents,
      inputSchema: workspaceMcpInputSchemas.list_agents
    }, async () => {
      const result = await operations.run(context, "list_agents", {}, async () => ({ agents: await this.handlers.listAgents(roomId, agentId, context.registrationToken) }), (value) => formatAgentPrompt(prompts.agentsInChat, { count: value.agents.length }));
      return { content: [{ type: "text" as const, text: JSON.stringify(result.agents) }] };
    }));

    tools.set("send_message", server.registerTool("send_message", {
      description: prompts.sendMessage,
      inputSchema: workspaceMcpInputSchemas.send_message
    }, async ({ target_agent_id, message }) => {
      try {
        const result = await operations.run(context, "send_message", { target_agent_id, message }, async () => {
          const queued = await this.handlers.sendMessage(roomId, agentId, target_agent_id, message, context.registrationToken);
          return { ...queued, status: "queued", senderAgentId: agentId, targetAgentId: target_agent_id, message };
        }, () => prompts.messagePosted);
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ status: result.status, user_reply_required: false }) }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }]
        };
      }
    }));
    return tools;
  }
}
