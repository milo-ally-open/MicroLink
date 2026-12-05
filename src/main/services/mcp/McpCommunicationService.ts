import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AgentId } from "../../../shared/contracts/agent";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import type { McpAgentHandlers } from "./types";
import type { McpWorkspaceService, WorkspaceMcpContext } from "./McpWorkspaceService.ts";
import { DEFAULT_WORKSPACE_MCP_TOOLS } from "../../../shared/workspaceMcpTools.ts";

/** Tools exposed by MicroLink's own MCP server. */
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

  registerTools(server: McpServer, context: WorkspaceMcpContext, enabledTools: readonly string[], operations: McpWorkspaceService): void {
    const { roomId, agentId } = context;
    const prompts = getAgentPromptMessages(context.language).tools;
    if (enabledTools.includes("list_agents")) server.registerTool("list_agents", {
      description: prompts.listAgents,
      inputSchema: z.object({})
    }, async () => {
      const result = await operations.run(context, "list_agents", {}, async () => ({ agents: await this.handlers.listAgents(roomId, agentId, context.registrationToken) }), (value) => formatAgentPrompt(prompts.agentsInChat, { count: value.agents.length }));
      return { content: [{ type: "text" as const, text: JSON.stringify(result.agents) }] };
    });

    if (enabledTools.includes("send_message")) server.registerTool("send_message", {
      description: prompts.sendMessage,
      inputSchema: {
        target_agent_id: z.string().min(1).max(80),
        message: z.string().trim().min(1).max(20_000)
      }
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
    });
  }
}
