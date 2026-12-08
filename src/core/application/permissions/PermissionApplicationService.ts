import { randomUUID } from "node:crypto";
import type { AgentId } from "../../../shared/contracts/agent";
import type { CoreEvent, PermissionOption, PermissionRequestEvent } from "../../../shared/contracts/events";
import type { PermissionEventPublisher, PermissionRequestInput, PermissionRequestPort } from "../ports/PermissionRequestPort";

interface PendingPermission {
  event: PermissionRequestEvent;
  resolve: (optionId: string) => void;
  timer: NodeJS.Timeout;
}

const MAX_WAIT_MS = 30 * 60 * 1000;

function decisionOf(optionId: string, option: PermissionOption | undefined): "allow" | "session" | "deny" | "cancelled" {
  if (optionId === "cancelled") return "cancelled";
  if (option?.kind === "allow_session") return "session";
  if (option?.kind?.startsWith("allow")) return "allow";
  if (option?.kind?.startsWith("reject")) return "deny";
  return optionId.startsWith("allow") ? "allow" : "deny";
}

/** Core-owned permission lifecycle and snapshot source for all inbound approval requests. */
export class PermissionApplicationService implements PermissionRequestPort {
  private readonly pending = new Map<string, PendingPermission>();
  private readonly publish: PermissionEventPublisher;
  private readonly maxWaitMs: number;

  constructor(publish: PermissionEventPublisher, maxWaitMs = MAX_WAIT_MS) {
    this.publish = publish;
    this.maxWaitMs = maxWaitMs;
  }

  request(input: PermissionRequestInput): Promise<string> {
    const approvalId = randomUUID();
    const event: PermissionRequestEvent = { ...input, type: "permission_request", approvalId };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const pending = this.pending.get(approvalId);
        if (!pending) return;
        this.pending.delete(approvalId);
        this.emitResult(pending.event, "cancelled", undefined, "timed_out");
        pending.resolve("cancelled");
      }, this.maxWaitMs);
      this.pending.set(approvalId, { event, resolve, timer });
      this.publish(event);
    });
  }

  getPendingRequests(): PermissionRequestEvent[] {
    return Array.from(this.pending.values(), ({ event }) => event);
  }

  answer(approvalId: string, optionId: string): void {
    const pending = this.pending.get(approvalId);
    if (!pending) throw new Error("该权限请求已失效。");
    const option = pending.event.options.find((candidate) => candidate.optionId === optionId);
    if (!option && optionId !== "cancelled") throw new Error("无效的权限选项。");
    clearTimeout(pending.timer);
    this.pending.delete(approvalId);
    this.emitResult(pending.event, optionId, option);
    pending.resolve(optionId);
  }

  cancelAgent(agentId: AgentId): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.agentId === agentId) this.cancel(approvalId, pending);
    }
  }

  cancelRoom(roomId: string): void {
    for (const [approvalId, pending] of this.pending) {
      if (pending.event.roomId === roomId) this.cancel(approvalId, pending);
    }
  }

  cancelAll(): void {
    for (const [approvalId, pending] of this.pending) this.cancel(approvalId, pending);
  }

  private cancel(approvalId: string, pending: PendingPermission): void {
    clearTimeout(pending.timer);
    this.pending.delete(approvalId);
    this.emitResult(pending.event, "cancelled", undefined);
    pending.resolve("cancelled");
  }

  private emitResult(event: PermissionRequestEvent, optionId: string, option?: PermissionOption, override?: "timed_out"): void {
    const result: CoreEvent = {
      type: "permission_result",
      roomId: event.roomId,
      agentId: event.agentId,
      approvalId: event.approvalId,
      source: event.source,
      scope: option?.kind === "allow_session" ? "session" : event.scope,
      decision: override ?? decisionOf(optionId, option),
      title: event.title,
      target: event.description,
      at: Date.now()
    };
    this.publish(result);
  }
}
