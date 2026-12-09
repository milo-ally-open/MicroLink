import type { McpServer } from "@modelcontextprotocol/server";
import type { AgentId } from "../../../../../shared/contracts/agent";
import type { AppLanguage } from "../../../../../shared/contracts/application";
import { getAgentPromptMessages } from "../../../../../shared/agentPromptI18n.ts";
import type { UserQuestionRequest } from "../../../../../core/application/ports/UserQuestionPort";
import { workspaceMcpInputSchemas } from "../../runtime/McpToolSchemas.ts";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";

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

  registerTool(server: McpServer, roomId: string, agentId: AgentId, _enabled: boolean, language: AppLanguage = "en", registrationToken = ""): RegisteredMcpTool {
    const prompts = getAgentPromptMessages(language).tools;
    return server.registerTool("ask_user_question", {
      description: prompts.askUserQuestion,
      inputSchema: workspaceMcpInputSchemas.ask_user_question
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
