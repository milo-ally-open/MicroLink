import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { CoreEvent } from "../../../../shared/contracts/events.ts";
import type { AgentConfiguration, AgentId } from "../../../../shared/contracts/agent.ts";
import type { AttachmentReference, PromptRequest } from "../../../../shared/contracts/acp.ts";
import type { WorkspaceFolderAssociation } from "../../../../shared/contracts/workspace.ts";
import type { WorkspaceFolderLookupPort } from "../../../../core/application/ports/ApplicationStateRepository.ts";
import type { AgentChatMember } from "../../../../core/application/ports/AgentChatMember.ts";
import type { AgentCollaborationApplicationService, AgentCollaborationDelivery } from "../../../../core/application/communication/AgentCollaborationApplicationService.ts";
import type { ConversationApplicationService } from "../../../../core/application/communication/ConversationApplicationService.ts";
import type { PermissionRequestPort } from "../../../../core/application/ports/PermissionRequestPort.ts";
import type { AgentSessionPort } from "../../../../core/application/ports/AgentSessionPort.ts";
import type { RuntimeStatus } from "../../../../shared/contracts/agent.ts";
import type { AgentSkillDescriptor, AgentSkillSelection } from "../../../../shared/contracts/skills.ts";
import { discoverAgentSkills, resolveAgentSkillDetails } from "./AgentSkillService.ts";
import { WorkspaceService } from "../../workspace/WorkspaceService.ts";
import { AcpSessionRuntime, type AcpSessionContext } from "./AcpSessionRuntime.ts";
import type { AcpConnection } from "./protocol/common/AcpConnection.ts";

/** Owns conversation dispatch, workspace scoping, and live ACP session lifecycle. */
export class AcpConversationSessionService implements AgentSessionPort {
  private readonly runtime: AcpSessionRuntime;
  private readonly skillCatalogCache = new Map<string, { expiresAt: number; catalog: AgentSkillDescriptor[] }>();
  private readonly skillCatalogRequests = new Map<string, Promise<AgentSkillDescriptor[]>>();
  private readonly dependencies: {
    baseWorkspace: WorkspaceService;
    workspaceFolders: WorkspaceFolderLookupPort;
    permissions: PermissionRequestPort;
    conversations: ConversationApplicationService;
    collaboration: AgentCollaborationApplicationService;
    emit: (event: CoreEvent) => void;
    getStatus: () => RuntimeStatus;
    getAgents: () => AgentConfiguration[];
    getHarnesses: () => import("../../../../shared/contracts/harness.ts").HarnessConfiguration[];
    userDataPath: string;
    createConnection: (agent: AgentConfiguration, roomId: string, context: AcpSessionContext) => AcpConnection;
  };

  constructor(dependencies: AcpConversationSessionService["dependencies"]) {
    this.dependencies = dependencies;
    this.runtime = new AcpSessionRuntime(
      (agent, roomId, context) => dependencies.createConnection(agent, roomId, context),
      dependencies.emit,
      (roomId) => dependencies.permissions.cancelRoom(roomId),
      (agentId) => dependencies.permissions.cancelAgent(agentId)
    );
  }

  get sessions(): AcpConnection[] { return this.runtime.all; }
  getStatus(): RuntimeStatus { return this.dependencies.getStatus(); }
  invalidateSkillCatalog(): void { this.skillCatalogCache.clear(); }
  async listAgentSkills(workspaceId: string, agentIds: AgentId[]): Promise<AgentSkillDescriptor[]> {
    const associations = this.dependencies.workspaceFolders.getWorkspaceFolderAssociations(workspaceId);
    if (associations === null) throw new Error("Workspace not found.");
    const workspaceAgentIds = new Set(this.dependencies.getStatus().agents.filter((agent) => agent.configured).map((agent) => agent.id));
    const requested = [...new Set(agentIds)];
    if (requested.some((id) => !workspaceAgentIds.has(id))) throw new Error("Skill catalog requested for an unavailable Agent.");
    const agents = this.dependencies.getAgents().filter((agent) => requested.includes(agent.id) && agent.configured);
    const workspaceFolders = associations.filter((folder) => folder.kind === "local").map((folder) => folder.path);
    const harnesses = this.dependencies.getHarnesses().filter((harness) => agents.some((agent) => agent.harnessId === harness.id));
    const cacheKey = createHash("sha256").update(JSON.stringify({
      workspaceId,
      workspaceFolders,
      userDataPath: this.dependencies.userDataPath,
      agents: agents.map((agent) => ({ id: agent.id, harnessId: agent.harnessId, harnessProfile: agent.harnessProfile, capabilities: agent.capabilities })),
      harnesses
    })).digest("hex");
    const cached = this.skillCatalogCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.skillCatalogCache.delete(cacheKey);
      this.skillCatalogCache.set(cacheKey, cached);
      return cached.catalog;
    }
    this.skillCatalogCache.delete(cacheKey);
    const existingRequest = this.skillCatalogRequests.get(cacheKey);
    if (existingRequest) return existingRequest;

    const request = discoverAgentSkills({ agents, harnesses, userDataPath: this.dependencies.userDataPath, workspaceFolders });
    this.skillCatalogRequests.set(cacheKey, request);
    try {
      const catalog = await request;
      this.skillCatalogCache.set(cacheKey, { catalog, expiresAt: Date.now() + 30_000 });
      while (this.skillCatalogCache.size > 32) this.skillCatalogCache.delete(this.skillCatalogCache.keys().next().value!);
      return catalog;
    } finally {
      if (this.skillCatalogRequests.get(cacheKey) === request) this.skillCatalogRequests.delete(cacheKey);
    }
  }
  sessionsForAgent(agentId: AgentId): AcpConnection[] { return this.runtime.sessionsForAgent(agentId); }
  currentForAgent(agentId: AgentId): AcpConnection | undefined { return this.runtime.currentForAgent(agentId); }
  latestWorkspace(): WorkspaceService { return this.runtime.latestWorkspace(this.dependencies.baseWorkspace); }

  async prompt(request: PromptRequest): Promise<{ accepted: true }> {
    return this.dependencies.conversations.dispatch(request, this.dependencies.getAgents(), this.dependencies.collaboration, {
      prepareWorkspace: (turn, attachments) => this.prepareConversationWorkspace(turn, attachments),
      ensureSession: async (turn, agentId, initialMcpGroupIds) => {
        const agent = this.dependencies.getAgents().find((candidate) => candidate.id === agentId);
        if (!agent) throw new Error("The selected Agent is no longer configured.");
        const existing = this.runtime.sessionsForAgent(agentId).find((session) => session.roomId === turn.roomId);
        const needsConnectionCheck = !existing || existing.status !== "online" || existing.language !== turn.language;
        const checkId = needsConnectionCheck ? randomUUID() : "";
        const publishCheck = (status: "checking" | "succeeded" | "failed", detail?: string) => {
          if (!checkId) return;
          this.dependencies.emit({ type: "agent_connection_check", checkId, roomId: turn.roomId, agentId, status, ...(detail ? { detail } : {}), at: Date.now() });
        };
        if (needsConnectionCheck) publishCheck("checking");
        try {
          const session = await this.runtime.ensureSession(turn.roomId, agentId, agent, undefined, initialMcpGroupIds);
          if (needsConnectionCheck) publishCheck("succeeded");
          return session;
        } catch (error) {
          if (needsConnectionCheck) publishCheck("failed", error instanceof Error ? error.message : String(error));
          throw error;
        }
      },
      flushCollaboration: (roomId, agentId) => this.dependencies.collaboration.flush(roomId, agentId),
      resolveSkills: async (turn, agentId, selections: AgentSkillSelection[]) => {
        if (!selections.length) return { instructions: [], mcpGroupIds: [] };
        const agent = this.dependencies.getAgents().find((candidate) => candidate.id === agentId);
        if (!agent) throw new Error("The selected Agent is no longer configured.");
        const associations = this.dependencies.workspaceFolders.getWorkspaceFolderAssociations(turn.workspaceId);
        if (!associations) throw new Error("Workspace not found while resolving Skills.");
        const workspaceFolders = associations.filter((folder) => folder.kind === "local").map((folder) => folder.path);
        const harness = this.dependencies.getHarnesses().find((candidate) => candidate.id === agent.harnessId);
        return resolveAgentSkillDetails({ agent, harness, userDataPath: this.dependencies.userDataPath, workspaceFolders, selections, language: turn.language });
      }
    });
  }

  private async prepareConversationWorkspace(
    turn: ReturnType<ConversationApplicationService["prepare"]>,
    attachments: AttachmentReference[]
  ): Promise<void> {
    const { roomId, workspaceId, workspaceFolders, language } = turn;
    const savedAssociations = this.dependencies.workspaceFolders.getWorkspaceFolderAssociations(workspaceId);
    const workspaceAssociations: WorkspaceFolderAssociation[] = savedAssociations
      ?? workspaceFolders.map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder }));
    // Persisted associations win because the local folder projection may lag after remote roots change.
    const localFolders = savedAssociations
      ? workspaceAssociations.filter((folder) => folder.kind === "local").map((folder) => folder.path)
      : workspaceFolders;
    if (!workspaceAssociations.length) throw new Error("Add a local or remote folder to this workspace before messaging an Agent.");
    // The user-level VibeStudio plugin folder is a dedicated ACP workspace root.
    // This lets an Agent author plugins without granting access to the rest of userData.
    const pluginDevelopmentRoot = path.join(this.dependencies.userDataPath, "plugins");
    const scopedLocalFolders = [...new Set([...localFolders, pluginDevelopmentRoot])];
    const scopedAssociations: WorkspaceFolderAssociation[] = [
      ...workspaceAssociations,
      { id: "vibestudio-plugin-development", kind: "local", path: pluginDevelopmentRoot }
    ];
    const sessionWorkspace = new WorkspaceService(scopedLocalFolders);
    await sessionWorkspace.setPaths(scopedLocalFolders);
    for (const attachment of attachments) {
      if (!attachment || typeof attachment.name !== "string" || attachment.name.length > 180 || typeof attachment.mimeType !== "string" ||
        typeof attachment.path !== "string" || attachment.path.length > 4096 || (attachment.kind !== "image" && attachment.kind !== "file")) {
        throw new Error("附件引用格式无效。");
      }
      await sessionWorkspace.validateFilePath(attachment.path);
    }
    const workspaceKey = JSON.stringify({ workspaceId, localPaths: sessionWorkspace.paths, workspaceAssociations: scopedAssociations });
    const previousWorkspaceKey = this.runtime.getRoomContext(roomId)?.workspaceKey;
    this.runtime.setRoomContext(roomId, { workspaceKey, workspaceId, language, workspace: sessionWorkspace, workspaceAssociations: scopedAssociations });
    if (previousWorkspaceKey && previousWorkspaceKey !== workspaceKey) this.dependencies.collaboration.clearRoom(roomId);
  }

  deleteConversation(roomId: string): void {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) throw new Error("无效的对话 ID。");
    this.runtime.deleteRoom(roomId);
    this.dependencies.collaboration.clearRoom(roomId);
  }

  cancel(roomId: string): void { this.runtime.cancelRoom(roomId); }

  cancelAgent(roomId: string, agentId: AgentId): void {
    this.dependencies.conversations.cancelQueuedMessages(roomId, agentId);
    this.runtime.cancelAgent(roomId, agentId);
    this.dependencies.collaboration.clearAgent(roomId, agentId);
  }

  disposeAgent(agentId: AgentId): void { this.runtime.disposeAgent(agentId); }
  getAgentStatus(roomId: string, agentId: AgentId): AgentChatMember["status"] { return this.runtime.getAgentStatus(roomId, agentId); }

  async deliverCollaborationMessage(input: AgentCollaborationDelivery): Promise<boolean> {
    const agent = this.dependencies.getAgents().find((candidate) => candidate.id === input.targetAgentId);
    if (!agent?.configured) return false;
    return this.runtime.deliver(input, agent);
  }

  handleMcpHostExit(registrations: Array<{ roomId: string; agentId: AgentId }>, exitCode: number | null): void {
    this.runtime.handleHostExit(registrations, exitCode);
  }

  dispose(): void { this.runtime.dispose(); }
}
