import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AgentId } from "../../../shared/types";
import type { McpAgentHandlers } from "./types";

/** Tools exposed by MicroLink's own MCP server. */
export const DEFAULT_MCP_TOOLS = ["list_agents", "send_message", "ask_user_question"] as const;

/**
 * Agent-to-agent collaboration tools: listing the participants of a room and
 * sending a directed message to one of them.
 */
export class McpCommunicationService {
  constructor(private readonly handlers: McpAgentHandlers) {}

  registerTools(server: McpServer, roomId: string, agentId: AgentId, enabledTools: readonly string[]): void {
    if (enabledTools.includes("list_agents")) server.registerTool("list_agents", {
      description: "列出当前MicroLink会话中已配置的其他 Agent，以及它们的连接状态。离线 Agent 也可以按需启动。",
      inputSchema: z.object({})
    }, async () => ({
      content: [{ type: "text" as const, text: JSON.stringify(this.handlers.listAgents(roomId, agentId)) }]
    }));

    if (enabledTools.includes("send_message")) server.registerTool("send_message", {
      description: "向当前MicroLink会话中的另一位已配置 Agent 发送协作消息。对方离线时会按需启动，忙碌时消息会排队；对方的回复会进入共享聊天记录。协作转发最多四跳，请避免循环转发。",
      inputSchema: {
        target_agent_id: z.string().min(1).max(80),
        message: z.string().trim().min(1).max(20_000)
      }
    }, async ({ target_agent_id, message }) => {
      try {
        const result = await this.handlers.sendMessage(roomId, agentId, target_agent_id, message);
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ ...result, status: "queued", note: "消息已加入目标 Agent 会话；其回复将显示在共享聊天记录中。" }) }]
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
