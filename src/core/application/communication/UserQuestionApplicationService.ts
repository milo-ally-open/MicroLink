import { randomUUID } from "node:crypto";
import type { CoreEvent } from "../../../shared/contracts/events";
import type { UserQuestionPort, UserQuestionRequest } from "../ports/UserQuestionPort";

interface PendingQuestion {
  event: Extract<CoreEvent, { type: "question_request" }>;
  timer: NodeJS.Timeout;
  resolve(answer: string | null): void;
}

const MAX_WAIT_MS = 30 * 60 * 1000;

/** Holds an Agent turn until the user answers, independent of MCP or Electron IPC. */
export class UserQuestionApplicationService implements UserQuestionPort {
  private readonly pending = new Map<string, PendingQuestion>();
  private readonly emit: (event: CoreEvent) => void;
  private readonly maxWaitMs: number;

  constructor(emit: (event: CoreEvent) => void, maxWaitMs = MAX_WAIT_MS) {
    this.emit = emit;
    this.maxWaitMs = maxWaitMs;
  }

  ask(input: UserQuestionRequest): Promise<string | null> {
    return new Promise((resolve) => {
      const questionId = randomUUID();
      const event = { type: "question_request" as const, questionId, ...input };
      const timer = setTimeout(() => {
        this.pending.delete(questionId);
        this.emitResult(event, "timed_out");
        resolve(null);
      }, this.maxWaitMs);
      this.pending.set(questionId, { event, timer, resolve });
      this.emit(event);
    });
  }

  getPendingQuestions(): Array<Extract<CoreEvent, { type: "question_request" }>> {
    return Array.from(this.pending.values(), (pending) => pending.event);
  }

  answer(questionId: string, action: "accept" | "cancel", answer?: string): void {
    const pending = this.pending.get(questionId);
    if (!pending) throw new Error("The question has already ended or the session has closed.");
    clearTimeout(pending.timer);
    this.pending.delete(questionId);
    const response = action === "accept" ? (answer ?? "").trim() || null : null;
    this.emitResult(pending.event, response ? "answered" : "cancelled");
    pending.resolve(response);
  }

  dispose(): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      this.emitResult(pending.event, "shutdown");
      pending.resolve(null);
    }
    this.pending.clear();
  }

  private emitResult(event: PendingQuestion["event"], outcome: "answered" | "cancelled" | "timed_out" | "shutdown"): void {
    this.emit({ type: "question_result", questionId: event.questionId, roomId: event.roomId, agentId: event.agentId, outcome, at: Date.now() });
  }
}
