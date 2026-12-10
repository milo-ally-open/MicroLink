import type { CoreEvent } from "../../../../shared/contracts/events.ts";
import type { AgentConfiguration, AgentId } from "../../../../shared/contracts/agent.ts";
import type { AppLanguage } from "../../../../shared/contracts/application.ts";
import type { AgentChatMember } from "../../../../core/application/ports/AgentChatMember.ts";
import type { AgentCollaborationDelivery } from "../../../../core/application/communication/AgentCollaborationApplicationService.ts";
import type { WorkspaceService } from "../../workspace/WorkspaceService.ts";
import type { WorkspaceFolderAssociation } from "../../../../shared/contracts/workspace.ts";
import type { AcpConnection } from "./protocol/common/AcpConnection.ts";

export interface AcpSessionContext {
  workspaceKey: string;
  workspaceId: string;
  language: AppLanguage;
  workspace: WorkspaceService;
  workspaceAssociations: WorkspaceFolderAssociation[];
}

export type AcpConnectionFactory = (
  agent: AgentConfiguration,
  roomId: string,
  context: AcpSessionContext
) => AcpConnection;

/** Owns live ACP client sessions and their conversation/workspace scope. */
export class AcpSessionRuntime {
  private readonly sessions = new Map<string, AcpConnection>();
  private readonly roomContexts = new Map<string, AcpSessionContext>();
  private readonly createConnection: AcpConnectionFactory;
  private readonly emit: (event: CoreEvent) => void;
  private readonly cancelRoomPermissions: (roomId: string) => void;
  private readonly cancelAgentPermissions: (agentId: AgentId) => void;

  constructor(
    createConnection: AcpConnectionFactory,
    emit: (event: CoreEvent) => void,
    cancelRoomPermissions: (roomId: string) => void,
    cancelAgentPermissions: (agentId: AgentId) => void
  ) {
    this.createConnection = createConnection;
    this.emit = emit;
    this.cancelRoomPermissions = cancelRoomPermissions;
    this.cancelAgentPermissions = cancelAgentPermissions;
  }

  get all(): AcpConnection[] {
    return [...this.sessions.values()];
  }

  getRoomContext(roomId: string): AcpSessionContext | undefined {
    return this.roomContexts.get(roomId);
  }

  latestWorkspace(fallback: WorkspaceService): WorkspaceService {
    const contexts = [...this.roomContexts.values()];
    return contexts[contexts.length - 1]?.workspace ?? fallback;
  }

  sessionsForAgent(agentId: AgentId): AcpConnection[] {
    return this.all.filter((session) => session.agentId === agentId);
  }

  currentForAgent(agentId: AgentId): AcpConnection | undefined {
    return this.sessionsForAgent(agentId).find((session) =>
      session.status === "online" || session.status === "busy" || session.status === "connecting"
    );
  }

  setRoomContext(roomId: string, context: AcpSessionContext): void {
    const current = this.roomContexts.get(roomId);
    if (current && current.workspaceKey !== context.workspaceKey) this.disposeRoomSessions(roomId);
    this.roomContexts.set(roomId, context);
  }

  async ensureSession(
    roomId: string,
    agentId: AgentId,
    agent: AgentConfiguration,
    context = this.roomContexts.get(roomId),
    initialMcpGroupIds: readonly string[] = []
  ): Promise<AcpConnection> {
    if (!context) throw new Error("The conversation workspace is not ready.");
    const key = this.sessionKey(roomId, agentId);
    const old = this.sessions.get(key);
    if (old?.status === "busy") return old;
    if (old?.status === "online" && old.language === context.language) return old;
    if (old?.status === "connecting") {
      try {
        await old.start();
        if (old.language === context.language) return old;
      } catch {
        if (this.sessions.get(key) === old) this.sessions.delete(key);
        old.dispose();
      }
    }
    old?.dispose();

    const connection = this.createConnection(agent, roomId, context);
    this.sessions.set(key, connection);
    try {
      await connection.start(initialMcpGroupIds);
      return connection;
    } catch (error) {
      if (this.sessions.get(key) === connection) this.sessions.delete(key);
      connection.dispose();
      throw error;
    }
  }

  deleteRoom(roomId: string): void {
    this.disposeRoomSessions(roomId);
    this.roomContexts.delete(roomId);
  }

  cancelRoom(roomId: string): void {
    for (const connection of this.sessions.values()) if (connection.roomId === roomId) connection.cancel();
  }

  cancelAgent(roomId: string, agentId: AgentId): void {
    this.sessions.get(this.sessionKey(roomId, agentId))?.cancel();
  }

  disposeAgent(agentId: AgentId): void {
    for (const [key, session] of this.sessions) {
      if (session.agentId !== agentId) continue;
      session.dispose();
      this.sessions.delete(key);
    }
    this.cancelAgentPermissions(agentId);
  }

  disposeRoomSessions(roomId: string): void {
    for (const [key, session] of this.sessions) {
      if (session.roomId !== roomId) continue;
      session.dispose();
      this.sessions.delete(key);
    }
    this.cancelRoomPermissions(roomId);
  }

  getAgentStatus(roomId: string, agentId: AgentId): AgentChatMember["status"] {
    return this.sessions.get(this.sessionKey(roomId, agentId))?.status ?? "offline";
  }

  async deliver(input: AgentCollaborationDelivery, agent: AgentConfiguration): Promise<boolean> {
    const { roomId, targetAgentId, context } = input;
    let connection = this.sessions.get(this.sessionKey(roomId, targetAgentId));
    if (!connection || connection.status === "offline" || connection.status === "error" || connection.language !== context.language) {
      const roomContext = this.roomContexts.get(roomId);
      if (!roomContext) return false;
      try {
        connection = await this.ensureSession(roomId, targetAgentId, agent, {
          ...roomContext,
          workspaceId: context.workspaceId,
          language: context.language
        });
      } catch {
        return false;
      }
    }
    if (connection.status === "busy") return false;
    try {
      await connection.prompt(input.prompt, context.userName);
    } catch {
      // The ACP adapter reports prompt failures through its normal event channel.
    }
    return true;
  }

  handleHostExit(registrations: Array<{ roomId: string; agentId: AgentId }>, exitCode: number | null): void {
    const affected = new Set(registrations.map(({ roomId, agentId }) => this.sessionKey(roomId, agentId)));
    for (const key of affected) {
      const connection = this.sessions.get(key);
      if (!connection) continue;
      connection.dispose();
      this.sessions.delete(key);
      this.emit({
        type: "agent_error",
        roomId: connection.roomId,
        agentId: connection.agentId,
        message: `VibeStudio MCP Host exited (code ${exitCode ?? "unknown"}). Send another message to reconnect.`
      });
    }
  }

  dispose(): void {
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
    for (const roomId of this.roomContexts.keys()) this.cancelRoomPermissions(roomId);
    this.roomContexts.clear();
  }

  private sessionKey(roomId: string, agentId: AgentId): string {
    return `${roomId}\u0000${agentId}`;
  }
}
