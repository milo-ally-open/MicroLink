import type { AgentId } from "../../../shared/contracts/agent";
import type { CoreEvent } from "../../../shared/contracts/events";

export interface UserQuestionRequest {
  roomId: string;
  agentId: AgentId;
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowCustom: boolean;
}

/** Application boundary used to suspend an Agent turn until the user responds. */
export interface UserQuestionPort {
  ask(input: UserQuestionRequest): Promise<string | null>;
  getPendingQuestions(): Array<Extract<CoreEvent, { type: "question_request" }>>;
  answer(questionId: string, action: "accept" | "cancel", answer?: string): void;
  dispose(): void;
}
