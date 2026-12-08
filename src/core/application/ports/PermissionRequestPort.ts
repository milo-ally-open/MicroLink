import type { AgentId } from "../../../shared/contracts/agent";
import type { CoreEvent, PermissionRequestEvent } from "../../../shared/contracts/events";

export type PermissionRequestInput = Omit<PermissionRequestEvent, "type" | "approvalId">;

/** Pending approval lifecycle shared by Core, ACP sessions, and guarded tool use cases. */
export interface PermissionRequestPort {
  request(input: PermissionRequestInput): Promise<string>;
  getPendingRequests(): PermissionRequestEvent[];
  answer(approvalId: string, optionId: string): void;
  cancelAgent(agentId: AgentId): void;
  cancelRoom(roomId: string): void;
  cancelAll(): void;
}

export type PermissionEventPublisher = (event: CoreEvent) => void;
