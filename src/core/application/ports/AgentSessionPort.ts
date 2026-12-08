import type { AgentId, RuntimeStatus } from "../../../shared/contracts/agent";
import type { PromptRequest } from "../../../shared/contracts/acp";
import type { ExtensionInventory } from "../../../shared/contracts/harness";

/** Live Agent sessions behind the Harness ACP adapters. */
export interface AgentSessionPort {
  getStatus(): RuntimeStatus;
  getExtensionInventory(): Promise<ExtensionInventory>;
  prompt(request: PromptRequest): Promise<{ accepted: true }>;
  deleteConversation(roomId: string): void;
  cancel(roomId: string): void;
  cancelAgent(roomId: string, agentId: AgentId): void;
}
