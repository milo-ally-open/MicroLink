import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CoreEvent } from "../../../../shared/contracts/events.ts";
import type { AgentConfiguration, AgentId, AgentRuntimeState, RuntimeStatus } from "../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration, HarnessId } from "../../../../shared/contracts/harness.ts";
import type { PromptRequest } from "../../../../shared/contracts/acp.ts";
import { ACP_PROTOCOL_LABEL } from "../../../../shared/acpProtocol.ts";
import type { PermissionRequestPort } from "../../../../core/application/ports/PermissionRequestPort.ts";
import type { NodeRuntime } from "../../../utils/nodeRuntime.ts";
import { diagnosticError } from "../../../utils/diagnosticLog.ts";
import { resolveApplicationWorkingDirectory } from "../../../infrastructure/applicationWorkingDirectory.ts";
import { resolveHarnessDshHome } from "../dsh/index.ts";
import { AcpConnection } from "./protocol/common/AcpConnection.ts";
import { CodexLoginService, resolveCodexHome } from "../codex/index.ts";
import type { AgentChatMember } from "../../../../core/application/ports/AgentChatMember.ts";
import type { AgentCollaborationApplicationService, AgentCollaborationDelivery } from "../../../../core/application/communication/AgentCollaborationApplicationService.ts";
import type { ConversationApplicationService } from "../../../../core/application/communication/ConversationApplicationService.ts";
import type { AgentToolServerPort } from "../../../../core/application/ports/AgentToolServerPort.ts";
import { readSavedSettings, type HarnessLaunchMigrationBackup } from "./protocol/common/HarnessRegistry.ts";
import { AttachmentUploads } from "./protocol/common/attachmentUploads.ts";
import { DeepSeekLoginService, DeepSeekPatches } from "../dsh/index.ts";
import type { AgentSettingsApplicationService } from "../../../../core/application/agent/AgentSettingsApplicationService.ts";
import type { WorkspaceFolderLookupPort } from "../../../../core/application/ports/ApplicationStateRepository.ts";
import type { UserQuestionPort } from "../../../../core/application/ports/UserQuestionPort.ts";
import { HarnessUsageService } from "../../usage/HarnessUsageService.ts";
import { WorkspaceService } from "../../workspace/index.ts";
import { AcpConversationSessionService } from "./AcpConversationSessionService.ts";
import type { AgentCommunicationRuntimePort } from "../../../../core/application/ports/AgentCommunicationRuntimePort.ts";
import type { HarnessInstallationApplicationService } from "../../../../core/application/harness/HarnessInstallationApplicationService.ts";
import { configuredAgent as toConfiguredAgent, HarnessLaunchService, type AgentDefinition } from "./HarnessLaunchService.ts";
import { HarnessConfigurationProbeService } from "./HarnessConfigurationProbeService.ts";
import { HarnessAuthenticationService } from "./HarnessAuthenticationService.ts";
import { AcpConfigurationRegistry } from "./AcpConfigurationRegistry.ts";
import { AcpCommunicationRuntimeService } from "./AcpCommunicationRuntimeService.ts";
import { AcpHarnessAdministrationService } from "./AcpHarnessAdministrationService.ts";

const SETTINGS_VERSION = 2;

export class AcpManager {
  readonly workspace: WorkspaceService;
  readonly permissions: PermissionRequestPort;
  readonly sessions: AcpConversationSessionService;
  readonly attachments: AttachmentUploads;
  readonly communicationRuntime: AgentCommunicationRuntimePort;
  readonly harnessAdministration: AcpHarnessAdministrationService;
  private readonly runtime: NodeRuntime | null;
  private readonly installations: HarnessInstallationApplicationService;
  private readonly settingsPath: string;
  private readonly agentSettingsStore: AgentSettingsApplicationService;
  private readonly workspaceFolders: WorkspaceFolderLookupPort;
  private readonly codexHomePath: string;
  private readonly codexTempPath: string;
  private readonly appRoot: string;
  private readonly deepseekPatches: DeepSeekPatches;
  private readonly defaultDshHomePath: string;
  private readonly configuration: AcpConfigurationRegistry;
  private readonly openExternal: (url: string) => Promise<void>;
  private readonly authentication: HarnessAuthenticationService;
  private readonly collaboration: AgentCollaborationApplicationService;
  private readonly conversations: ConversationApplicationService;
  private readonly communication: AgentToolServerPort;
  private readonly questions: UserQuestionPort;
  private readonly usage: HarnessUsageService;
  private readonly harnessLaunch: HarnessLaunchService;
  private readonly harnessProbe: HarnessConfigurationProbeService;

  constructor(
    private readonly userDataPath: string,
    private readonly emit: (event: CoreEvent) => void,
    dependencies: {
      agentSettings: AgentSettingsApplicationService;
      workspaceFolders: WorkspaceFolderLookupPort;
      applicationRoot: string;
      resourcesRoot: string | null;
      initialWorkspacePath: string;
      openExternal: (url: string) => Promise<void>;
      collaboration: AgentCollaborationApplicationService;
      conversations: ConversationApplicationService;
      communication: AgentToolServerPort;
      questions: UserQuestionPort;
      permissions: PermissionRequestPort;
      runtime: NodeRuntime | null;
      installations: HarnessInstallationApplicationService;
    }
  ) {
    this.appRoot = resolveApplicationWorkingDirectory(dependencies.applicationRoot);
    this.openExternal = dependencies.openExternal;
    this.settingsPath = path.join(userDataPath, "settings.json");
    this.agentSettingsStore = dependencies.agentSettings;
    this.workspaceFolders = dependencies.workspaceFolders;
    this.collaboration = dependencies.collaboration;
    this.conversations = dependencies.conversations;
    this.codexHomePath = resolveCodexHome(undefined, userDataPath).path;
    this.codexTempPath = path.join(userDataPath, "codex-temp");
    this.deepseekPatches = new DeepSeekPatches({
      userDataPath,
      templatePath: dependencies.resourcesRoot
        ? path.join(dependencies.resourcesRoot, "dsh-acp.patch.yml")
        : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "configuration", "dsh-acp.patch.yml"),
      capabilityPolicyPath: dependencies.resourcesRoot
        ? path.join(dependencies.resourcesRoot, "dsh-agent-capability-policy.mjs")
        : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "configuration", "dsh-agent-capability-policy.mjs")
    });
    this.configuration = new AcpConfigurationRegistry({
      settings: this.agentSettingsStore,
      deepseekPatches: this.deepseekPatches,
      disposeAgent: (agentId) => this.sessions.disposeAgent(agentId),
      cancelHarnessLogins: (harnessId) => this.authentication.cancelLogins(harnessId),
      verificationFor: (harness) => this.harnessProbe.verificationFor(harness),
      saveSettings: () => this.saveSettings()
    });
    this.defaultDshHomePath = resolveHarnessDshHome(undefined, userDataPath);
    this.runtime = dependencies.runtime;
    this.installations = dependencies.installations;
    this.harnessLaunch = new HarnessLaunchService({
      applicationRoot: this.appRoot,
      userDataPath,
      codexHomePath: this.codexHomePath,
      codexTempPath: this.codexTempPath,
      defaultDshHomePath: this.defaultDshHomePath,
      runtime: this.runtime,
      installations: this.installations,
      deepseekPatches: this.deepseekPatches,
      getHarness: (id) => this.configuration.getHarness(id)
    });
    this.usage = new HarnessUsageService({
      userDataPath,
      runtime: this.runtime,
      codexHomePath: this.codexHomePath,
      codexTempPath: this.codexTempPath,
      appRoot: this.appRoot,
      searchDirectories: () => this.harnessLaunch.searchDirectories(),
      environmentFor: (harness) => this.harnessLaunch.environmentForHarness(harness)
    });
    this.workspace = new WorkspaceService(dependencies.initialWorkspacePath);
    this.harnessProbe = new HarnessConfigurationProbeService({
      installations: this.installations,
      runtime: this.runtime,
      deepseekPatches: this.deepseekPatches,
      launch: this.harnessLaunch,
      workspacePath: () => this.workspace.path,
      getHarness: (id) => this.configuration.getHarness(id),
      saveVerifiedHarness: async (harness) => {
        this.configuration.updateHarness(harness);
        await this.saveSettings();
      }
    });
    this.permissions = dependencies.permissions;
    this.questions = dependencies.questions;
    this.communication = dependencies.communication;
    this.sessions = new AcpConversationSessionService({
      baseWorkspace: this.workspace,
      workspaceFolders: this.workspaceFolders,
      permissions: this.permissions,
      conversations: this.conversations,
      collaboration: this.collaboration,
      emit,
      getStatus: () => this.getStatus(),
      getAgents: () => this.harnessAdministration.getAgents(),
      getHarnesses: () => this.configuration.harnessConfigurations,
      userDataPath,
      createConnection: (agent, roomId, context) => {
        const definition = this.configuration.getAgent(agent.id);
        if (!definition) throw new Error("The selected Agent is no longer configured.");
        const { launch, environment } = this.harnessLaunch.requireLaunch(definition, { roomId, workspace: context.workspace });
        return new AcpConnection(
          agent,
          roomId,
          launch,
          context.workspace,
          this.permissions,
          this.communication,
          emit,
          environment,
          this.openExternal,
          context.workspaceId,
          context.language,
          context.workspaceAssociations
        );
      }
    });
    this.attachments = new AttachmentUploads();
    this.communicationRuntime = new AcpCommunicationRuntimeService(this.communication);
    const loginOptions = {
      appRoot: this.appRoot,
      userDataPath,
      fallbackCwd: () => this.workspace.path,
      environment: (harness: HarnessConfiguration) => this.harnessLaunch.environmentForHarness(harness),
      searchDirectories: this.harnessLaunch.searchDirectories(),
      nodeRuntimePath: this.runtime?.path ?? null
    };
    const deepSeekLogin = new DeepSeekLoginService({ ...loginOptions, userDataPath });
    const codexLogin = new CodexLoginService({ ...loginOptions, codexHomePath: this.codexHomePath });
    this.authentication = new HarnessAuthenticationService({
      getHarness: (id) => this.configuration.getHarness(id),
      getAgent: (id) => this.harnessAdministration.getAgents().find((agent) => agent.id === id),
      getAgentDefinition: (id) => this.configuration.getAgent(id),
      getWorkspace: () => this.sessions.latestWorkspace(),
      permissions: this.permissions,
      communication: this.communication,
      emit,
      openExternal: this.openExternal,
      launch: this.harnessLaunch,
      installations: this.installations,
      deepseekPatches: this.deepseekPatches,
      deepSeekLogin,
      codexLogin
    });
    this.harnessAdministration = new AcpHarnessAdministrationService({
      configuration: this.configuration,
      installations: this.installations,
      launch: this.harnessLaunch,
      probe: this.harnessProbe,
      authentication: this.authentication,
      sessions: this.sessions,
      permissions: this.permissions,
      communication: this.communication,
      usage: this.usage,
      openExternal: this.openExternal
    });
  }

  async initialize(): Promise<void> {
    await mkdir(this.userDataPath, { recursive: true });
    await mkdir(this.codexTempPath, { recursive: true });

    let savedSettings: unknown = null;
    let savedWorkspace = "";
    const databaseSettings = this.agentSettingsStore.load();
    if (databaseSettings.initialized) {
      savedSettings = databaseSettings.settings;
      savedWorkspace = databaseSettings.workspacePath;
    } else {
      try {
        const legacy = JSON.parse(await readFile(this.settingsPath, "utf8")) as Record<string, unknown>;
        savedSettings = legacy;
        savedWorkspace = typeof legacy.workspace === "string" ? legacy.workspace : "";
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Could not migrate legacy MicroLink settings:", diagnosticError(error));
      }
    }
    if (savedWorkspace && existsSync(savedWorkspace)) {
      await this.workspace.setPath(savedWorkspace).catch(() => undefined);
    }

    const saved = readSavedSettings(savedSettings);
    let harnesses = saved.harnesses;
    if (saved.migrations.length && !await this.preserveHarnessMigrationBackup(saved.migrations)) {
      const previousById = new Map(saved.migrations.map((migration) => [migration.id, migration.previousConfiguration]));
      harnesses = harnesses.map((harness) => previousById.get(harness.id) ?? harness);
    }
    this.configuration.replaceHarnesses(harnesses);

    try {
      await this.installations.refresh(this.configuration.harnessConfigurations);
    } catch (error) {
      console.warn("Could not finish local Harness discovery:", diagnosticError(error));
    }

    if (saved.legacyAgents) {
      this.configuration.restoreAgents(saved.legacyAgents);
    }
    await this.saveSettings();
    await this.deepseekPatches.writeAll(this.configuration.agentDefinitions, (id: HarnessId) => this.configuration.getHarness(id));
  }

  private configuredAgent(agent: AgentDefinition): AgentConfiguration {
    const harness = this.configuration.getHarness(agent.harnessId);
    return toConfiguredAgent(agent, harness, this.harnessLaunch.inspect(agent, harness ?? null));
  }

  getStatus(): RuntimeStatus {
    const live = {} as Record<string, AgentRuntimeState>;
    for (const agent of this.configuration.agentDefinitions) {
      const sessions = this.sessions.sessionsForAgent(agent.id)
        .map((session) => ({ roomId: session.roomId, status: session.status }));
      const state = sessions.some((session) => session.status === "busy")
        ? "busy"
        : sessions.some((session) => session.status === "online")
          ? "online"
          : sessions.some((session) => session.status === "connecting")
            ? "connecting"
            : sessions.some((session) => session.status === "error") ? "error" : "offline";
      live[agent.id] = { id: agent.id, state, sessions };
    }
    return {
      protocol: ACP_PROTOCOL_LABEL,
      workspace: this.workspace.path,
      nodeVersion: this.runtime?.version ?? null,
      harnesses: this.harnessAdministration.getHarnesses(),
      agents: this.harnessAdministration.getAgents(),
      agentTemplates: this.configuration.defaultTemplates().map((agent) => this.configuredAgent(this.configuration.definitionFromTemplate(agent))),
      live,
      communicationMcp: this.communication.getStatus()
    };
  }

  /**
   * Preview an image that a chat message references by local path. Paths are
   * validated against every registered workspace folder; the token only carries
   * a realpath captured after that validation.
   */
  /** Open a workspace file with the operating system's default application. */
  /** Every folder registered by any workspace, not just the active one. */
  async prompt(request: PromptRequest): Promise<{ accepted: true }> {
    return this.sessions.prompt(request);
  }

  deleteConversation(roomId: string): void {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) throw new Error("无效的对话 ID。");
    this.sessions.deleteConversation(roomId);
  }

  cancel(roomId: string): void {
    this.sessions.cancel(roomId);
  }

  cancelAgent(roomId: string, agentId: AgentId): void {
    this.sessions.cancelAgent(roomId, agentId);
  }

  async dispose(): Promise<void> {
    this.attachments.dispose();
    this.authentication.dispose();
    this.sessions.dispose();
    await this.communication.dispose();
    this.collaboration.dispose();
  }

  private async saveSettings(): Promise<void> {
    this.agentSettingsStore.save({
      version: SETTINGS_VERSION,
      workspace: this.workspace.path,
      harnesses: this.harnessAdministration.getHarnesses(),
      agents: this.configuration.agentDefinitions
    }, this.workspace.path);
  }

  private async preserveHarnessMigrationBackup(migrations: HarnessLaunchMigrationBackup[]): Promise<boolean> {
    const directory = path.join(this.userDataPath, "harness-migration-backups");
    const filename = `legacy-launch-${Date.now()}.json`;
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, filename), JSON.stringify({
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        migrations
      }, null, 2), { flag: "wx", mode: 0o600 });
      return true;
    } catch {
      console.warn("Could not back up the old Harness launch configuration. The existing launch settings will be kept.");
      return false;
    }
  }

  getCollaborationAgentStatus(roomId: string, agentId: AgentId): AgentChatMember["status"] {
    return this.sessions.getAgentStatus(roomId, agentId);
  }

  async deliverCollaborationMessage(input: AgentCollaborationDelivery): Promise<boolean> {
    return this.sessions.deliverCollaborationMessage(input);
  }

  handleMcpHostExit(registrations: Array<{ roomId: string; agentId: AgentId }>, exitCode: number | null): void {
    this.sessions.handleMcpHostExit(registrations, exitCode);
  }
}
