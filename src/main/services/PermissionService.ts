import { randomUUID } from "node:crypto";
import type { AcpEvent, AgentId, PermissionOption, PermissionRequestEvent } from "../../shared/types";

interface PendingPermission {
  event: PermissionRequestEvent;
  resolve: (optionId: string) => void;
}

export class PermissionService {
  private pending = new Map<string, PendingPermission>();

  constructor(private readonly emit: (event: AcpEvent) => void) {}

  request(input: Omit<PermissionRequestEvent, "type" | "approvalId">): Promise<string> {
    const approvalId = randomUUID();
    const event: PermissionRequestEvent = { ...input, type: "permission_request", approvalId };
    return new Promise((resolve) => {
      this.pending.set(approvalId, { event, resolve });
      this.emit(event);
    });
  }

  answer(approvalId: string, optionId: string): void {
    const pending = this.pending.get(approvalId);
    if (!pending) throw new Error("该权限请求已失效。");
    const valid = pending.event.options.some((option: PermissionOption) => option.optionId === optionId);
    if (!valid && optionId !== "cancelled") throw new Error("无效的权限选项。");
    this.pending.delete(approvalId);
    pending.resolve(optionId);
  }

  cancelAgent(agentId: AgentId): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.agentId !== agentId) continue;
      this.pending.delete(approvalId);
      pending.resolve("cancelled");
    }
  }

  cancelRoom(roomId: string): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.roomId !== roomId) continue;
      this.pending.delete(approvalId);
      pending.resolve("cancelled");
    }
  }

  cancelAll(): void {
    for (const [approvalId, pending] of this.pending) {
      this.pending.delete(approvalId);
      pending.resolve("cancelled");
    }
  }
}
