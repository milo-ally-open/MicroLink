import { randomUUID } from "node:crypto";
import type { AcpEvent, AgentId } from "../../../../shared/types";

export interface UserQuestionInput {
  roomId: string;
  agentId: AgentId;
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowCustom: boolean;
}

interface PendingQuestion {
  timer: NodeJS.Timeout;
  resolve: (answer: string | null) => void;
}

/** Longer than any realistic turn; a forgotten card must not leak forever. */
const MAX_WAIT_MS = 30 * 60 * 1000;

/**
 * Blocks an MCP `ask_user_question` call until the user answers, so the Agent
 * genuinely waits (unlike Codex's own asynchronous question tool). The pending
 * card is rendered inside the chat by the renderer.
 */
export class QuestionService {
  private readonly pending = new Map<string, PendingQuestion>();

  constructor(private readonly emit: (event: AcpEvent) => void) {}

  ask(input: UserQuestionInput): Promise<string | null> {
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
