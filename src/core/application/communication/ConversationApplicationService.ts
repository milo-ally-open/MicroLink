import type { AgentConfiguration, AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import type { AttachmentReference, PromptRequest } from "../../../shared/contracts/acp";
import { getAgentPromptMessages, normalizePromptLanguage } from "../../../shared/agentPromptI18n.ts";
import type { AgentCollaborationApplicationService } from "./AgentCollaborationApplicationService";
import { withWorkspaceRoster } from "./workspaceRosterPrompt.ts";
import type { AgentSkillSelection } from "../../../shared/contracts/skills";

export interface ConversationMember {
  id: AgentId;
  name: string;
}

export interface PreparedConversationTurn {
  roomId: string;
  workspaceId: string;
  workspaceName: string;
  agentIds: AgentId[];
  workspaceAgentIds: AgentId[];
  text: string;
  userName: string;
  language: AppLanguage;
  workspaceFolders: string[];
}

export interface ConversationSessionPort {
  agentId: AgentId;
  status: string;
  prompt(text: string, userName: string): Promise<void>;
  configureSkillMcpGroups(groupIds: readonly string[]): Promise<void>;
}

export interface ResolvedAgentSkills { instructions: string[]; mcpGroupIds: string[] }

/** ACP runtime capabilities used by the conversation application use case. */
export interface ConversationSessionRuntimePort {
  prepareWorkspace(turn: PreparedConversationTurn, attachments: AttachmentReference[]): Promise<void>;
  ensureSession(turn: PreparedConversationTurn, agentId: AgentId, initialMcpGroupIds?: readonly string[]): Promise<ConversationSessionPort>;
  flushCollaboration(roomId: string, agentId: AgentId): Promise<unknown>;
  resolveSkills(turn: PreparedConversationTurn, agentId: AgentId, selections: AgentSkillSelection[]): Promise<ResolvedAgentSkills>;
}

const MAX_PROMPT_ATTACHMENTS = 12;

/** Shared conversation input rules and localized Agent roster prompts. */
export class ConversationApplicationService {
  private readonly promptQueues = new Map<string, Promise<void>>();
  private readonly promptQueueEpochs = new Map<string, number>();

  prepare(request: PromptRequest, agents: AgentConfiguration[]): PreparedConversationTurn {
    if (!request || typeof request !== "object") throw new Error("Provide a valid conversation request.");
    const roomId = request.roomId;
    const text = typeof request.text === "string" ? request.text.trim() : "";
    const requestedAgentIds = Array.isArray(request.agentIds) ? request.agentIds : [];
    const agentIds = [...new Set(requestedAgentIds.filter((id): id is AgentId => typeof id === "string"))];
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId) || !text || text.length > 1_000_000 || !agentIds.length || requestedAgentIds.some((id) => typeof id !== "string")) {
      throw new Error("Provide a valid chat ID, message, and at least one Agent.");
    }
    const attachments = Array.isArray(request.attachments) ? request.attachments : [];
    if (attachments.length > MAX_PROMPT_ATTACHMENTS) throw new Error(`A message can include at most ${MAX_PROMPT_ATTACHMENTS} attachments.`);
    if (typeof request.workspaceId !== "string" || !/^[a-zA-Z0-9_-]{1,180}$/.test(request.workspaceId)) throw new Error("Select a valid workspace before sending a message.");
    if (!Array.isArray(request.workspaceFolders) || request.workspaceFolders.length > 20 || request.workspaceFolders.some((folder) => typeof folder !== "string" || !folder.trim() || folder.length > 4096)) {
      throw new Error("Select valid workspace folders before sending a message.");
    }

    const configuredAgents = agents.filter((agent) => agent.configured);
    const agentById = new Map(configuredAgents.map((agent) => [agent.id, agent]));
    const missing = agentIds.filter((id) => !agentById.has(id));
    if (missing.length) {
      const hints = missing.map((id) => agents.find((agent) => agent.id === id)?.setupHint).filter(Boolean);
      throw new Error(hints[0] || "Configure the selected Agent connection before sending a message.");
    }

    const configuredAgentIds = new Set(configuredAgents.map((agent) => agent.id));
    const requestedWorkspaceAgentIds = Array.isArray(request.workspaceAgentIds) ? request.workspaceAgentIds : [...configuredAgentIds];
    const workspaceAgentIds = [...new Set(requestedWorkspaceAgentIds.filter((id): id is AgentId => typeof id === "string" && configuredAgentIds.has(id)))];
    if (agentIds.some((id) => !workspaceAgentIds.includes(id))) throw new Error("A selected Agent is not a member of the current workspace.");
    const selections = request.skillSelections;
    if (selections !== undefined) {
      if (!selections || typeof selections !== "object" || Array.isArray(selections)) throw new Error("Invalid Skill selection.");
      for (const [agentId, values] of Object.entries(selections)) {
        if (!agentIds.includes(agentId) || !Array.isArray(values) || values.length > 12 || values.some((item) => !item || !/^[a-f0-9]{64}$/.test(item.id) || !/^[a-f0-9]{64}$/.test(item.contentHash))) {
          throw new Error("Invalid Skill selection for this conversation turn.");
        }
      }
    }

    const language = normalizePromptLanguage(request.language);
    const rawUserName = typeof request.userName === "string" ? request.userName.trim().replace(/[\r\n]+/g, " ").slice(0, 60) : "";
    const userName = rawUserName && rawUserName !== "本机用户" ? rawUserName : getAgentPromptMessages(language).defaultUserName;
    const workspaceName = typeof request.workspaceName === "string" ? request.workspaceName.trim().replace(/[\r\n]+/g, " ").slice(0, 100) : "";
    return { roomId, workspaceId: request.workspaceId, workspaceName, agentIds, workspaceAgentIds, text, userName, language, workspaceFolders: [...request.workspaceFolders] };
  }

  async dispatch(
    request: PromptRequest,
    agents: AgentConfiguration[],
    collaboration: AgentCollaborationApplicationService,
    runtime: ConversationSessionRuntimePort
  ): Promise<{ accepted: true }> {
    const turn = this.prepare(request, agents);
    const attachments = Array.isArray(request.attachments) ? request.attachments : [];
    await runtime.prepareWorkspace(turn, attachments);
    const skillContexts = await Promise.all(turn.agentIds.map((agentId) =>
      runtime.resolveSkills(turn, agentId, request.skillSelections?.[agentId] ?? [])
    ));
    const sessions = await Promise.all(turn.agentIds.map((agentId, index) =>
      runtime.ensureSession(turn, agentId, skillContexts[index]?.mcpGroupIds ?? [])
    ));
    const members = turn.workspaceAgentIds.map((id) => ({ id, name: agents.find((agent) => agent.id === id)?.name ?? id }));
    collaboration.setRoomContext(turn.roomId, {
      workspaceId: turn.workspaceId,
      workspaceName: turn.workspaceName,
      language: turn.language,
      userName: turn.userName,
      members
    });
    for (const [index, session] of sessions.entries()) {
      const skillContext = skillContexts[index] ?? { instructions: [], mcpGroupIds: [] };
      const queueKey = `${turn.roomId}\0${session.agentId}`;
      const epoch = this.promptQueueEpochs.get(queueKey) ?? 0;
      const previous = this.promptQueues.get(queueKey);
      let markStarted!: () => void;
      const started = new Promise<void>((resolve) => { markStarted = resolve; });
      const runPrompt = async () => {
        if ((this.promptQueueEpochs.get(queueKey) ?? 0) !== epoch) return;
        try {
          await session.configureSkillMcpGroups(skillContext.mcpGroupIds);
          const localizedHeader = turn.language === "zh-CN" ? "[本轮为该 Agent 选择的 Skills]" : turn.language === "ja" ? "[この Agent に選択された Skills]" : "[Skills selected for this Agent in this turn]";
          const instructions = skillContext.instructions.length ? `\n\n${localizedHeader}\n\n${skillContext.instructions.join("\n\n---\n\n")}` : "";
          const prompt = this.withWorkspaceRoster(`${turn.text}${instructions}`, members, session.agentId, turn.workspaceName, turn.language);
          const promptRun = session.prompt(prompt, turn.userName);
          markStarted();
          await promptRun;
        } finally {
          markStarted();
          await runtime.flushCollaboration(turn.roomId, session.agentId);
        }
      };
      const queued = previous
        ? previous.catch(() => undefined).then(runPrompt).catch(() => undefined)
        : runPrompt().catch(() => undefined);
      this.promptQueues.set(queueKey, queued);
      void queued.finally(() => {
        if (this.promptQueues.get(queueKey) === queued) this.promptQueues.delete(queueKey);
      });
      if (!previous) await started;
    }
    return { accepted: true };
  }

  cancelQueuedMessages(roomId: string, agentId: AgentId): void {
    const queueKey = `${roomId}\0${agentId}`;
    this.promptQueueEpochs.set(queueKey, (this.promptQueueEpochs.get(queueKey) ?? 0) + 1);
  }

  withWorkspaceRoster(text: string, members: readonly ConversationMember[], currentAgentId: AgentId, workspaceName: string, language: AppLanguage): string {
    return withWorkspaceRoster(text, members, currentAgentId, workspaceName, language);
  }
}
