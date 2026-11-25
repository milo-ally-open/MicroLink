import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AcpEvent, AgentId } from "../../../shared/types";
import type { McpQuestionInput } from "./types";

interface PendingQuestion {
  timer: NodeJS.Timeout;
  resolve: (answer: string | null) => void;
}

/** Longer than any realistic turn; a forgotten card must not leak forever. */
const MAX_WAIT_MS = 30 * 60 * 1000;

/**
 * The `ask_user_question` tool. Unlike Codex's asynchronous question tool the
 * MCP call stays pending until the user answers, so the Agent really waits. The
 * card is rendered inside the chat by the renderer.
 */
export class McpQuestionService {
  private readonly pending = new Map<string, PendingQuestion>();

  constructor(private readonly emit: (event: AcpEvent) => void) {}

  registerTool(server: McpServer, roomId: string, agentId: AgentId, enabled: boolean): void {
    if (!enabled) return;
    server.registerTool("ask_user_question", {
      description: "向当前用户提问并等待回答。需要用户做选择或补充信息时使用；用户回答后工具才返回，因此可以停下来等待，不会让用户错过问题。options 提供选项；allow_custom 为 true 时用户也可以自己输入。",
      inputSchema: {
        question: z.string().trim().min(1).max(2000),
        options: z.array(z.object({
          label: z.string().trim().min(1).max(200),
          description: z.string().trim().max(500).optional()
        })).max(8).optional(),
        allow_custom: z.boolean().optional()
      }
    }, async ({ question, options, allow_custom }) => {
      try {
        const answer = await this.ask({
          roomId,
          agentId,
          question,
          options: options ?? [],
          allowCustom: allow_custom !== false
        });
        return {
          content: [{ type: "text" as const, text: answer === null ? "用户跳过了这个问题。" : answer }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }]
        };
      }
    });
  }

  ask(input: McpQuestionInput & { roomId: string; agentId: AgentId }): Promise<string | null> {
    return new Promise((resolve) => {
      const questionId = randomUUID();
      const timer = setTimeout(() => {
        this.pending.delete(questionId);
        resolve(null);
      }, MAX_WAIT_MS);
      this.pending.set(questionId, { timer, resolve });
      this.emit({ type: "question_request", questionId, ...input });
    });
  }

  answer(questionId: string, action: "accept" | "cancel", answer?: string): void {
    const pending = this.pending.get(questionId);
    if (!pending) throw new Error("提问已结束或会话已关闭。");
    clearTimeout(pending.timer);
    this.pending.delete(questionId);
    pending.resolve(action === "accept" ? (answer ?? "").trim() || null : null);
  }

  dispose(): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.pending.clear();
  }
}
