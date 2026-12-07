import { randomUUID } from "node:crypto";
import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import type { AgentChatMember } from "../ports/AgentChatMember";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import { withWorkspaceRoster } from "./workspaceRosterPrompt.ts";

export interface AgentCollaborationMember {
  id: AgentId;
  name: string;
}

export interface AgentCollaborationContext {
  workspaceId: string;
  workspaceName: string;
  language: AppLanguage;
  userName: string;
  members: readonly AgentCollaborationMember[];
}

export interface AgentCollaborationDelivery {
  roomId: string;
  targetAgentId: AgentId;
  sourceAgentId: AgentId;
  messageId: string;
  message: string;
  prompt: string;
  context: AgentCollaborationContext;
}

/** Runtime operations are provided by the ACP adapter; policy and queue state stay in application. */
export interface AgentCollaborationRuntimePort {
  getAgentStatus(roomId: string, agentId: AgentId): AgentChatMember["status"];
  deliverMessage(input: AgentCollaborationDelivery): Promise<boolean>;
}

export type AgentCollaborationErrorCode = "INVALID_MESSAGE" | "SELF_MESSAGE" | "NOT_A_MEMBER" | "NO_CONTEXT" | "QUEUE_FULL";

export class AgentCollaborationError extends Error {
  readonly code: AgentCollaborationErrorCode;

  constructor(code: AgentCollaborationErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "AgentCollaborationError";
  }
}

interface QueuedMessage {
  id: string;
  sourceAgentId: AgentId;
  message: string;
}

const MAX_QUEUED_MESSAGES_PER_AGENT = 10;
const MAX_MESSAGE_LENGTH = 20_000;

/** Application use cases for room-scoped Agent discovery and message relay. */
export class AgentCollaborationApplicationService {
  private readonly contexts = new Map<string, AgentCollaborationContext>();
  private readonly queues = new Map<string, QueuedMessage[]>();
  private readonly workers = new Set<string>();
  private readonly runtime: AgentCollaborationRuntimePort;

  constructor(runtime: AgentCollaborationRuntimePort) {
    this.runtime = runtime;
  }

  setRoomContext(roomId: string, context: AgentCollaborationContext): void {
    const current = this.contexts.get(roomId);
    if (current && current.workspaceId !== context.workspaceId) this.clearRoom(roomId);
    this.contexts.set(roomId, {
      ...context,
      members: context.members.map((member) => ({ ...member }))
    });
  }

  listAgents(roomId: string, sourceAgentId: AgentId): AgentChatMember[] {
    const context = this.contexts.get(roomId);
    if (!context?.members.some((member) => member.id === sourceAgentId)) return [];
    return context.members
      .filter((member) => member.id !== sourceAgentId)
      .map((member) => ({ id: member.id, name: member.name, status: this.runtime.getAgentStatus(roomId, member.id) }));
  }

  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): { messageId: string } {
    const context = this.contexts.get(roomId);
    if (!context) throw new AgentCollaborationError("NO_CONTEXT", "The current chat has no active collaboration context.");
    if (sourceAgentId === targetAgentId) throw new AgentCollaborationError("SELF_MESSAGE", "An Agent cannot send a collaboration message to itself.");
    const memberIds = new Set(context.members.map((member) => member.id));
    if (!memberIds.has(sourceAgentId) || !memberIds.has(targetAgentId)) {
      throw new AgentCollaborationError("NOT_A_MEMBER", "Messages can only be sent to another Agent in the current chat.");
    }
    if (typeof message !== "string" || !message.trim() || message.length > MAX_MESSAGE_LENGTH) {
      throw new AgentCollaborationError("INVALID_MESSAGE", "Provide a collaboration message of 1 to 20000 characters.");
    }

    const key = this.queueKey(roomId, targetAgentId);
    const queue = this.queues.get(key) ?? [];
    if (queue.length >= MAX_QUEUED_MESSAGES_PER_AGENT) {
      throw new AgentCollaborationError("QUEUE_FULL", "The target Agent's collaboration queue is full. Try again later.");
    }
    const relay = { id: randomUUID(), sourceAgentId, message: message.trim() };
    queue.push(relay);
    this.queues.set(key, queue);
    void this.flush(roomId, targetAgentId);
    return { messageId: relay.id };
  }

  /** Retry queued messages after a target turn completes or a new message arrives. */
  async flush(roomId: string, targetAgentId: AgentId): Promise<void> {
    const key = this.queueKey(roomId, targetAgentId);
    if (this.workers.has(key)) return;
    this.workers.add(key);
    let activeQueue: QueuedMessage[] | undefined;
    try {
      const queue = this.queues.get(key);
      activeQueue = queue;
      const context = this.contexts.get(roomId);
      if (!queue?.length || !context) return;

      while (queue.length && this.queues.get(key) === queue) {
        const relay = queue[0];
        if (!relay) break;
        const relayPrompts = getAgentPromptMessages(context.language).relay;
        const sourceName = context.members.find((member) => member.id === relay.sourceAgentId)?.name ?? relay.sourceAgentId;
        const prompt = [
          formatAgentPrompt(relayPrompts.received, { name: sourceName, id: relay.id }),
          relayPrompts.process,
          withWorkspaceRoster("", context.members, targetAgentId, context.workspaceName, context.language),
          relayPrompts.message,
          relay.message
        ].filter(Boolean).join("\n");
        const delivered = await this.runtime.deliverMessage({
          roomId,
          targetAgentId,
          sourceAgentId: relay.sourceAgentId,
          messageId: relay.id,
          message: relay.message,
          prompt,
          context
        });
        if (!delivered) return;
        if (this.queues.get(key) !== queue || queue[0]?.id !== relay.id) return;
        queue.shift();
      }
    } catch {
      // Keep failed-to-connect messages queued; the next turn or relay retries them.
      return;
    } finally {
      this.workers.delete(key);
      const current = this.queues.get(key);
      if (current === activeQueue && !current?.length) this.queues.delete(key);
    }
  }

  clearAgent(roomId: string, agentId: AgentId): void {
    this.queues.delete(this.queueKey(roomId, agentId));
  }

  clearRoom(roomId: string): void {
    this.contexts.delete(roomId);
    for (const key of this.queues.keys()) {
      if (key.startsWith(`${roomId}\u0000`)) this.queues.delete(key);
    }
  }

  dispose(): void {
    this.contexts.clear();
    this.queues.clear();
    this.workers.clear();
  }

  private queueKey(roomId: string, agentId: AgentId): string {
    return `${roomId}\u0000${agentId}`;
  }
}
