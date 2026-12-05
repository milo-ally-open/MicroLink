import { randomUUID } from "node:crypto";
import type { AcpEvent } from "../../../shared/contracts/events";
import type { UserQuestionPort, UserQuestionRequest } from "../ports/UserQuestionPort";

interface PendingQuestion {
  timer: NodeJS.Timeout;
  resolve(answer: string | null): void;
}

const MAX_WAIT_MS = 30 * 60 * 1000;

/** Holds an Agent turn until the user answers, independent of MCP or Electron IPC. */
export class UserQuestionApplicationService implements UserQuestionPort {
  private readonly pending = new Map<string, PendingQuestion>();
  private readonly emit: (event: AcpEvent) => void;

  constructor(emit: (event: AcpEvent) => void) { this.emit = emit; }

  ask(input: UserQuestionRequest): Promise<string | null> {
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
    if (!pending) throw new Error("The question has already ended or the session has closed.");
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
