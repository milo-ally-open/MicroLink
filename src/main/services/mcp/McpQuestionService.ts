import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import { getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import type { UserQuestionRequest } from "../../../core/application/ports/UserQuestionPort";

export type QuestionToolHandler = (input: UserQuestionRequest, registrationToken: string) => Promise<string | null>;

/**
 * MCP adapter for `ask_user_question`. Question state and timeout policy live
 * in the application service; this class only translates MCP calls.
 */
export class McpQuestionService {
  private readonly askQuestion: QuestionToolHandler;

  constructor(askQuestion: QuestionToolHandler) {
    this.askQuestion = askQuestion;
  }

  registerTool(server: McpServer, roomId: string, agentId: AgentId, enabled: boolean, language: AppLanguage = "en", registrationToken = ""): void {
    if (!enabled) return;
    const prompts = getAgentPromptMessages(language).tools;
    server.registerTool("ask_user_question", {
      description: prompts.askUserQuestion,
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
        const inputValue: UserQuestionRequest = {
          roomId,
          agentId,
          question,
          options: options ?? [],
          allowCustom: allow_custom !== false
        };
        const answer = await this.askQuestion(inputValue, registrationToken);
        return {
          content: [{ type: "text" as const, text: answer === null ? prompts.questionSkipped : answer }]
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
