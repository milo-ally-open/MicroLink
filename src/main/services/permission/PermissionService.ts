import { randomUUID } from "node:crypto";
import type { AcpEvent, PermissionOption, PermissionRequestEvent } from "../../../shared/contracts/events";
import type { AgentId } from "../../../shared/contracts/agent";

interface PendingPermission {
  event: PermissionRequestEvent;
  resolve: (optionId: string) => void;
}

function decisionOf(optionId: string, option: PermissionOption | undefined): "allow" | "session" | "deny" | "cancelled" {
  if (optionId === "cancelled") return "cancelled";
  if (option?.kind === "allow_session") return "session";
  if (option?.kind?.startsWith("allow")) return "allow";
  if (option?.kind?.startsWith("reject")) return "deny";
  return optionId.startsWith("allow") ? "allow" : "deny";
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

  getPendingRequests(): PermissionRequestEvent[] {
    return Array.from(this.pending.values(), (pending) => pending.event);
  }

  answer(approvalId: string, optionId: string): void {
    const pending = this.pending.get(approvalId);
    if (!pending) throw new Error("该权限请求已失效。");
    const option = pending.event.options.find((candidate: PermissionOption) => candidate.optionId === optionId);
    const valid = Boolean(option);
    if (!valid && optionId !== "cancelled") throw new Error("无效的权限选项。");
    this.pending.delete(approvalId);
    this.emitResult(pending.event, optionId, option);
    pending.resolve(optionId);
  }

  cancelAgent(agentId: AgentId): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.agentId !== agentId) continue;
      this.pending.delete(approvalId);
      this.emitResult(pending.event, "cancelled", undefined);
      pending.resolve("cancelled");
    }
  }

  cancelRoom(roomId: string): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.roomId !== roomId) continue;
      this.pending.delete(approvalId);
      this.emitResult(pending.event, "cancelled", undefined);
      pending.resolve("cancelled");
    }
  }

  cancelAll(): void {
    for (const [approvalId, pending] of this.pending) {
      this.pending.delete(approvalId);
      this.emitResult(pending.event, "cancelled", undefined);
      pending.resolve("cancelled");
    }
  }

  /** Audit trail: the renderer persists this as an activity record. */
  private emitResult(event: PermissionRequestEvent, optionId: string, option: PermissionOption | undefined): void {
    this.emit({
      type: "permission_result",
      roomId: event.roomId,
      agentId: event.agentId,
      approvalId: event.approvalId,
      source: event.source,
      scope: option?.kind === "allow_session" ? "session" : event.scope,
      decision: decisionOf(optionId, option),
      title: event.title,
      target: event.description,
      at: Date.now()
    });
  }
}
