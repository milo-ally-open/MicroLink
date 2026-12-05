import type { AgentId } from "../../../shared/contracts/agent";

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
  answer(questionId: string, action: "accept" | "cancel", answer?: string): void;
  dispose(): void;
}
