import { app, shell } from "electron";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { AcpEvent } from "../../../shared/contracts/events";
import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentRuntimeState, AgentUpdate, ReasoningEffort, RuntimeStatus } from "../../../shared/contracts/agent";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, ExtensionInventory, HarnessCapabilityProfile, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot, HarnessVerification } from "../../../shared/contracts/harness";
import type { AttachmentReference, PromptRequest, StartAttachmentUploadRequest } from "../../../shared/contracts/acp";
import { capabilityProfileOf } from "../../../shared/agentCapabilities";
import { ACP_PROTOCOL_LABEL } from "../../../shared/acpProtocol";
import { PermissionService } from "../PermissionService";
import type { NodeRuntime } from "../../utils/nodeRuntime";
import { diagnosticError } from "../../utils/diagnosticLog";
import { resolveApplicationWorkingDirectory } from "../../infrastructure/applicationWorkingDirectory";
import { buildLaunchCommand, harnessSearchDirectories, type LaunchCommand } from "../../utils/launchCommand";
import { resolveHarnessDshHome } from "./dsh/dshHome";
import { resolveCodexHome, resolveDshAccountHome } from "./common/harnessAccountHome";
import { AcpConnection } from "./common/AcpConnection";
import { AcpMethodAuthenticationProvider, AgentAuthenticationManager } from "./common/AgentAuthenticationManager";
import type { AgentChatMember } from "../../../core/application/ports/AgentChatMember";
import type { AgentCollaborationApplicationService, AgentCollaborationDelivery } from "../../../core/application/communication/AgentCollaborationApplicationService";
import type { ConversationApplicationService } from "../../../core/application/communication/ConversationApplicationService";
import type { AgentToolServerPort } from "../../../core/application/ports/AgentToolServerPort";
import {
  agentTemplateForHarness, readSavedSettings, restoreAgentDefinitions, type HarnessLaunchMigrationBackup
} from "./common/HarnessRegistry";
import { capabilitiesForHarness, type AgentTemplate, type StoredAgent } from "../../../core/domain/agent/AgentConfiguration";
import { defaultHarnessConfigurations, harnessSignature, normalizeHarnessConfiguration, verificationFromReport } from "../../../core/domain/harness/HarnessConfiguration";
import { probeHarnessConfiguration } from "./common/HarnessProbe";
import { AttachmentUploads } from "./common/attachmentUploads";
import { collectExtensionInventory } from "./common/extensionInventory";
import { buildHarnessEnvironment } from "./common/harnessEnvironment";
import { ImagePreviews, type ImagePreviewTarget } from "./common/imagePreviews";
import { resolveWorkspaceFile } from "./common/workspaceFiles";
import { CodexLoginService } from "./codex/CodexLoginService";
import { DeepSeekLoginService } from "./dsh/DeepSeekLoginService";
import { DeepSeekPatches } from "./dsh/dshPatches";
import type { AgentSettingsApplicationService } from "../../../core/application/agent/AgentSettingsApplicationService";
import type { ApplicationDataApplicationService } from "../../../core/application/state/ApplicationDataApplicationService";
import type { UserQuestionPort } from "../../../core/application/ports/UserQuestionPort";
import { HarnessUsageService } from "../usage/HarnessUsageService";
import { WorkspaceService } from "../workspace";
import { AcpSessionRuntime } from "./AcpSessionRuntime";
import type { AgentRuntimePort } from "../../../core/application/ports/AgentRuntimePort";
import type { DesktopRuntimePort } from "../../desktop/DesktopRuntimePort";
import type { HarnessInstallationApplicationService } from "../../../core/application/harness/HarnessInstallationApplicationService";
import type { ResolvedHarnessLaunch } from "../../../core/application/ports/HarnessInstallationPort";

/** Stored agent settings. Harness name/profile are derived from the Harness registry. */
type AgentDefinition = StoredAgent;

const SETTINGS_VERSION = 2;

/** How long a test result may be attached to a save without re-testing. */
const PROBE_RESULT_TTL_MS = 30 * 60 * 1000;

export class AcpManager implements AgentRuntimePort, DesktopRuntimePort {
  readonly workspace: WorkspaceService;
  readonly permissions: PermissionService;
  private readonly runtime: NodeRuntime | null;
  private readonly installations: HarnessInstallationApplicationService;
  private readonly settingsPath: string;
  private readonly agentSettingsStore: AgentSettingsApplicationService;
  private readonly applicationData: ApplicationDataApplicationService;
  private readonly codexHomePath: string;
  private readonly codexTempPath: string;
  private readonly appRoot: string;
  private readonly deepseekPatches: DeepSeekPatches;
  private readonly defaultDshHomePath: string;
  private readonly harnesses = new Map<HarnessId, HarnessConfiguration>();
  private readonly agentSettings = new Map<AgentId, AgentDefinition>();
  /** Recent connectivity-test results, keyed by launch signature. */
  private readonly probeResults = new Map<string, { verification: HarnessVerification; at: number }>();
  private readonly images: ImagePreviews;
  private readonly uploads: AttachmentUploads;
  private readonly deepSeekLogin: DeepSeekLoginService;
  private readonly codexLogin: CodexLoginService;
  private readonly sessionRuntime: AcpSessionRuntime;
  private readonly collaboration: AgentCollaborationApplicationService;
  private readonly conversations: ConversationApplicationService;
  private readonly communication: AgentToolServerPort;
  private readonly questions: UserQuestionPort;
  private readonly authentication = new AgentAuthenticationManager();
  private readonly usage: HarnessUsageService;

  constructor(
    private readonly userDataPath: string,
    private readonly emit: (event: AcpEvent) => void,
    dependencies: {
      agentSettings: AgentSettingsApplicationService;
      applicationData: ApplicationDataApplicationService;
      collaboration: AgentCollaborationApplicationService;
      conversations: ConversationApplicationService;
      communication: AgentToolServerPort;
      questions: UserQuestionPort;
      runtime: NodeRuntime | null;
      installations: HarnessInstallationApplicationService;
    }
  ) {
    this.appRoot = resolveApplicationWorkingDirectory(app.isPackaged ? process.resourcesPath : app.getAppPath());
    this.settingsPath = path.join(userDataPath, "settings.json");
    this.agentSettingsStore = dependencies.agentSettings;
    this.applicationData = dependencies.applicationData;
    this.collaboration = dependencies.collaboration;
    this.conversations = dependencies.conversations;
    this.codexHomePath = resolveCodexHome(undefined, userDataPath).path;
    this.codexTempPath = path.join(userDataPath, "codex-temp");
    this.deepseekPatches = new DeepSeekPatches({
      userDataPath,
      templatePath: app.isPackaged
        ? path.join(process.resourcesPath, "dsh-acp.patch.yml")
        : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "dsh-acp.patch.yml"),
      capabilityPolicyPath: app.isPackaged
        ? path.join(process.resourcesPath, "dsh-agent-capability-policy.mjs")
        : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "dsh-agent-capability-policy.mjs")
    });
    this.defaultDshHomePath = resolveHarnessDshHome(undefined, userDataPath);
    this.runtime = dependencies.runtime;
    this.usage = new HarnessUsageService({
      userDataPath,
      runtime: this.runtime,
      codexHomePath: this.codexHomePath,
      codexTempPath: this.codexTempPath,
      appRoot: this.appRoot,
      searchDirectories: () => this.harnessSearchPaths(),
      environmentFor: (harness) => this.harnessEnvironment(harness)
    });
    const initialWorkspace = app.isPackaged ? app.getPath("documents") : this.appRoot;
    this.workspace = new WorkspaceService(initialWorkspace);
    this.permissions = new PermissionService(emit);
    this.questions = dependencies.questions;
    this.installations = dependencies.installations;
    this.communication = dependencies.communication;
    this.sessionRuntime = new AcpSessionRuntime((agent, roomId, context) => {
      const definition = this.agentSettings.get(agent.id);
      if (!definition) throw new Error("The selected Agent is no longer configured.");
      const { launch, environment } = this.launchFor(definition, { roomId, workspace: context.workspace });
      return new AcpConnection(
        agent,
        roomId,
        launch,
        context.workspace,
        this.permissions,
        this.communication,
        emit,
        environment,
        (url) => shell.openExternal(url),
        context.workspaceId,
        context.language,
        context.workspaceAssociations
      );
    }, emit, (roomId) => this.permissions.cancelRoom(roomId), (agentId) => this.permissions.cancelAgent(agentId));
    this.images = new ImagePreviews({
      generatedImagesRoot: path.join(this.codexHomePath, "generated_images"),
      workspaceRoots: () => this.workspaceRoots()
    });
    this.uploads = new AttachmentUploads();
    const loginOptions = {
      appRoot: this.appRoot,
      userDataPath,
      fallbackCwd: () => this.workspace.path,
      environment: (harness: HarnessConfiguration) => this.harnessEnvironment(harness),
      searchDirectories: this.harnessSearchPaths(),
      nodeRuntimePath: this.runtime?.path ?? null
    };
    this.deepSeekLogin = new DeepSeekLoginService({ ...loginOptions, userDataPath });
    this.codexLogin = new CodexLoginService({ ...loginOptions, codexHomePath: this.codexHomePath });
    for (const harness of defaultHarnessConfigurations()) this.harnesses.set(harness.id, harness);
    for (const agent of this.defaultAgents()) this.agentSettings.set(agent.id, agent);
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
    this.harnesses.clear();
    for (const harness of harnesses) this.harnesses.set(harness.id, harness);

    try {
      await this.installations.refresh([...this.harnesses.values()]);
    } catch (error) {
      console.warn("Could not finish local Harness discovery:", diagnosticError(error));
    }

    if (saved.legacyAgents) {
      this.agentSettings.clear();
      this.restoreAgents(saved.legacyAgents);
    }
    await this.saveSettings();
    await this.deepseekPatches.writeAll(this.agentSettings.values(), (id: HarnessId) => this.harnesses.get(id));
  }

  /** The first Harness that uses MicroLink's DeepSeek capability profile. */
  private deepseekHarness(): HarnessConfiguration | undefined {
    return [...this.harnesses.values()].find((harness) => capabilityProfileOf(harness.capabilityProfile) === "deepseek");
  }

  private codexHarness(): HarnessConfiguration | undefined {
    return [...this.harnesses.values()].find((harness) => capabilityProfileOf(harness.capabilityProfile) === "codex");
  }

  private restoreAgents(entries: unknown[]): void {
    for (const agent of restoreAgentDefinitions(entries, [...this.harnesses.values()], this.defaultTemplates())) {
      this.agentSettings.set(agent.id, agent);
    }
  }

  private defaultTemplates(): AgentTemplate[] {
    return [...this.harnesses.values()].map((harness) => agentTemplateForHarness(harness));
  }

  private defaultAgents(): AgentDefinition[] {
    const agents = this.defaultTemplates().map((template) => this.definitionFromTemplate(template));
    // The first seeded Agent is the default one; the id is not a policy input.
    if (agents.length) agents[0].isDefault = true;
    return agents;
  }

  private definitionFromTemplate(template: AgentTemplate): AgentDefinition {
    const { harnessName: _harnessName, harnessProfile: _harnessProfile, ...definition } = template;
    return definition;
  }

  private harnessSearchPaths(): string[] {
    return harnessSearchDirectories([
      ...(this.runtime ? [path.dirname(this.runtime.path)] : [])
    ]);
  }

  /** Resolves an agent's Harness into a spawn invocation without side effects. */
  private inspectLaunch(agent: AgentDefinition, session?: { roomId: string; workspace: WorkspaceService }) {
    return this.resolveHarnessLaunch(agent, this.harnesses.get(agent.harnessId) ?? null, session);
  }

  private resolveHarnessLaunch(agent: AgentDefinition, harness: HarnessConfiguration | null, session?: { roomId: string; workspace: WorkspaceService }): { launch: LaunchCommand | null; executablePath: string | null; error: string; harness: HarnessConfiguration | null } {
    if (!harness) {
      return { launch: null, executablePath: null, harness: null, error: `找不到 Agent「${agent.name}」所属的 Harness 配置。请重新创建 Harness，或删除这个 Agent。` };
    }
    if (harness.cwd && !existsSync(harness.cwd)) {
      return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」的工作目录不存在：${harness.cwd}` };
    }
    if (harness.launchMode === "manual" && /^node(?:\.exe)?$/i.test(harness.command.trim())) {
      const entry = harness.args[0];
      if (!entry) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」以 node 启动，但没有提供入口脚本参数。` };
      }
      if (path.isAbsolute(entry) && !existsSync(entry)) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」的入口脚本不存在：${entry}` };
      }
    }
    const effectiveHarness = { ...harness, args: this.deepseekPatches.effectiveArgs(agent, harness, session) };
    if (harness.launchMode === "auto") {
      const resolved = this.installations.resolveCached(effectiveHarness);
      if (!resolved.launch) {
        return {
          launch: null,
          executablePath: null,
          harness,
          error: resolved.installation?.detail || `The local ${harness.name} installation has not been found.`
        };
      }
      const launch: LaunchCommand = {
        command: resolved.launch.command,
        args: [...resolved.launch.args],
        ...(resolved.launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        ...(resolved.launch.env ? { env: { ...resolved.launch.env } } : {})
      };
      if (harness.cwd) launch.cwd = harness.cwd;
      return { launch, executablePath: resolved.launch.executablePath, error: "", harness };
    }

    const resolution = buildLaunchCommand(
      effectiveHarness,
      {
        searchDirectories: this.harnessSearchPaths(),
        baseDirectory: harness.cwd || this.appRoot,
        nodeRuntimePath: this.runtime?.path ?? null
      }
    );
    if (resolution.launch && harness.cwd) resolution.launch.cwd = harness.cwd;
    return { ...resolution, harness };
  }

  private configuredAgent(agent: AgentDefinition): AgentConfiguration {
    const harness = this.harnesses.get(agent.harnessId);
    const { error } = this.inspectLaunch(agent);
    return {
      ...agent,
      harnessName: harness?.name ?? agent.harnessId,
      harnessProfile: capabilityProfileOf(harness?.capabilityProfile),
      configured: !error,
      setupHint: error
    };
  }

  getHarnesses(): HarnessConfiguration[] {
    return [...this.harnesses.values()].map((harness) => {
      const installation = this.installations.get(harness.id);
      return {
        ...harness,
        args: [...harness.args],
        env: { ...harness.env },
        ...(installation ? { installation } : {})
      };
    });
  }

  async refreshHarnessInstallations(requested?: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    const targets = requested?.length
      ? requested.map(normalizeHarnessConfiguration).filter((value): value is HarnessConfiguration => Boolean(value))
      : [...this.harnesses.values()];
    if (requested && targets.length !== requested.length) throw new Error("Invalid Harness discovery request.");
    await this.installations.refresh(targets);
    if (!requested) return this.getHarnesses();
    return targets.map((harness) => ({ ...harness, installation: this.installations.get(harness.id) }));
  }

  getAgents(): AgentConfiguration[] {
    return [...this.agentSettings.values()].map((agent) => this.configuredAgent(agent));
  }

  getStatus(): RuntimeStatus {
    const live = {} as Record<string, AgentRuntimeState>;
    for (const agent of this.agentSettings.values()) {
      const sessions = this.sessionRuntime.sessionsForAgent(agent.id)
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
      harnesses: this.getHarnesses(),
      agents: this.getAgents(),
      agentTemplates: this.defaultTemplates().map((agent) => this.configuredAgent(agent)),
      live,
      communicationMcp: this.communication.getStatus()
    };
  }

  getPendingPermissions() {
    return this.permissions.getPendingRequests();
  }

  async getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot> {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    const profile = capabilityProfileOf(harness.capabilityProfile);
    if (profile !== "codex" && profile !== "deepseek") {
      return { harnessId, status: "notSupported", checkedAt: Date.now() };
    }
    const snapshot = await this.usage.read(harness);
    return { ...snapshot, harnessId };
  }

  hasDeepSeekUsageApiKey(): boolean {
    return this.usage.hasDeepSeekApiKey();
  }

  saveDeepSeekUsageApiKey(apiKey: string): Promise<void> {
    return this.usage.saveDeepSeekApiKey(apiKey);
  }

  async getExtensionInventory(): Promise<ExtensionInventory> {
    return collectExtensionInventory({
      harnesses: this.getHarnesses(),
      codexHomePath: resolveCodexHome(this.codexHarness(), this.userDataPath).path,
      deepseekHome: () => {
        const harness = this.deepseekHarness();
        return resolveHarnessDshHome(harness, this.userDataPath);
      }
    });
  }

  async configureAgents(updates: AgentUpdate[]): Promise<AgentConfiguration[]> {
    const prepared = this.agentSettingsStore.prepareConfiguration({
      updates,
      currentAgents: [...this.agentSettings.values()],
      harnesses: [...this.harnesses.values()],
      templates: this.defaultTemplates()
    });
    for (const id of prepared.changedAgentIds) this.sessionRuntime.disposeAgent(id);
    this.agentSettings.clear();
    for (const agent of prepared.agents) this.agentSettings.set(agent.id, agent);
    await this.deepseekPatches.writeAll(this.agentSettings.values(), (id: HarnessId) => this.harnesses.get(id));
    await this.saveSettings();
    return this.getAgents();
  }
  async configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    const prepared = this.agentSettingsStore.prepareHarnessConfiguration({
      harnesses,
      currentHarnesses: [...this.harnesses.values()],
      agents: [...this.agentSettings.values()],
      verificationFor: (harness) => this.verificationFor(harness)
    });
    const changed = new Set(prepared.changedHarnessIds);
    // A running sign-in page belongs to the launch configuration it started with.
    for (const id of changed) {
      this.deepSeekLogin.cancel(id);
      this.codexLogin.cancel(id);
    }

    this.harnesses.clear();
    for (const harness of prepared.harnesses) this.harnesses.set(harness.id, harness);
    for (const agent of this.agentSettings.values()) {
      const harness = this.harnesses.get(agent.harnessId);
      if (!harness) continue;
      agent.capabilities = capabilitiesForHarness(agent.capabilities, harness);
      if (changed.has(agent.harnessId)) this.sessionRuntime.disposeAgent(agent.id);
    }
    await this.deepseekPatches.writeAll(this.agentSettings.values(), (id: HarnessId) => this.harnesses.get(id));
    await this.saveSettings();
    return this.getHarnesses();
  }

  /**
   * Launches a Harness — saved or still a draft — and completes an ACP
   * handshake so the user can see that their configuration actually works.
   * The result is cached by launch signature, so saving that exact draft keeps
   * the verification the dialog just displayed.
   */
  async testHarnessConfiguration(value: HarnessConfiguration): Promise<HarnessProbeReport> {
    const harness = normalizeHarnessConfiguration(value);
    if (!harness) throw new Error("Harness 配置格式无效。");
    const effectiveHarness = { ...harness, args: this.deepseekPatches.effectiveArgs(this.definitionFromTemplate(agentTemplateForHarness(harness)), harness) };
    let launchOverride: LaunchCommand | undefined;
    let reportExecutable: string | undefined;
    let resolvedLaunch: ResolvedHarnessLaunch | undefined;
    if (harness.launchMode === "auto") {
      const resolved = await this.installations.resolve(effectiveHarness);
      if (!resolved.launch) {
        return {
          ok: false,
          checkedAt: Date.now(),
          durationMs: 0,
          error: {
            code: resolved.installation.state === "bridgeMissing" ? "missing-bridge" : resolved.installation.state === "unsupported" ? "unsupported-version" : "missing-harness",
            message: resolved.installation.detail || `The local ${harness.name} installation is not available.`,
            nextStep: `Install ${harness.name} or select its executable in manual connection mode.`
          }
        };
      }
      resolvedLaunch = resolved.launch;
      reportExecutable = resolved.installation.executablePath;
      launchOverride = {
        command: resolved.launch.command,
        args: [...resolved.launch.args],
        ...(resolved.launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        ...(resolved.launch.env ? { env: { ...resolved.launch.env } } : {})
      };
    } else {
      resolvedLaunch = undefined;
    }
    const report = await probeHarnessConfiguration({
      harness: effectiveHarness,
      ...(launchOverride ? { launchOverride, reportExecutable } : {}),
      workspace: this.workspace.path,
      searchDirectories: this.harnessSearchPaths(),
      nodeRuntimePath: this.runtime?.path ?? null,
      environment: this.harnessEnvironment(harness)
    });
    const signature = this.harnessSignatureFor(harness, resolvedLaunch);
    const verification = verificationFromReport(report, signature);
    this.probeResults.set(signature, { verification, at: Date.now() });
    if (this.probeResults.size > 32) {
      const oldest = [...this.probeResults.entries()].sort((left, right) => left[1].at - right[1].at)[0];
      if (oldest) this.probeResults.delete(oldest[0]);
    }
    // Only an existing, identical saved configuration may be marked as tested.
    const saved = this.harnesses.get(harness.id);
    if (saved && this.harnessSignatureFor(saved) === signature) {
      this.harnesses.set(harness.id, { ...saved, verification });
      await this.saveSettings();
    }
    return report;
  }

  private verificationFor(harness: HarnessConfiguration): HarnessVerification | undefined {
    const signature = this.harnessSignatureFor(harness);
    const cached = this.probeResults.get(signature);
    if (cached && Date.now() - cached.at <= PROBE_RESULT_TTL_MS) return cached.verification;
    const previous = this.harnesses.get(harness.id);
    if (previous && previous.verification && this.harnessSignatureFor(previous) === signature) return previous.verification;
    return undefined;
  }

  private harnessSignatureFor(harness: HarnessConfiguration, resolved?: ResolvedHarnessLaunch): string {
    const automatic = harness.launchMode === "auto" ? this.installations.resolveCached(harness) : null;
    const launch = resolved ?? automatic?.launch;
    const installation = automatic?.installation ?? this.installations.get(harness.id);
    return harnessSignature(harness, launch ? {
      command: launch.command,
      args: harness.args,
      executablePath: installation?.executablePath ?? launch.executablePath,
      version: installation?.version ?? launch.version
    } : undefined);
  }

  async listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog> {
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agent.configured) throw new Error(agent?.setupHint || "Agent 尚未配置。");
    const requestedModel = modelOverride?.trim();
    const current = this.sessionRuntime.currentForAgent(agentId);
    if (current && (requestedModel === undefined || requestedModel === agent.model)) {
      await current.start();
      return current.getModelCatalog();
    }
    const { launch, environment } = this.launchFor(agent);

    const workspace = this.sessionRuntime.latestWorkspace(this.workspace);
    const probeAgent = requestedModel === undefined ? agent : { ...agent, model: requestedModel };
    const probe = new AcpConnection(
      probeAgent,
      "model-catalog-" + randomUUID(),
      launch,
      workspace,
      this.permissions,
      this.communication,
      () => undefined,
      requestedModel === undefined ? environment : this.agentEnvironment(probeAgent),
      (url) => shell.openExternal(url)
    );
    try {
      await probe.start();
      return probe.getModelCatalog();
    } finally {
      await probe.close();
    }
  }

  /** Capabilities the Harness advertised, read without creating a chat session. */
  async getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport> {
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agent.configured) throw new Error(agent?.setupHint || "Agent 尚未配置。");
    const current = this.sessionRuntime.currentForAgent(agentId);
    if (current) {
      await current.start();
      return current.getCapabilities();
    }
    const { launch, environment } = this.launchFor(agent);
    const workspace = this.sessionRuntime.latestWorkspace(this.workspace);
    const probe = new AcpConnection(
      agent,
      "capabilities-" + randomUUID(),
      launch,
      workspace,
      this.permissions,
      this.communication,
      () => undefined,
      environment,
      (url) => shell.openExternal(url)
    );
    try {
      await probe.start();
      return probe.getCapabilities();
    } finally {
      await probe.close();
    }
  }

  async authenticateAgent(agentId: AgentId): Promise<void> {
    const definition = this.agentSettings.get(agentId);
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!definition || !agent) throw new Error("找不到该 Agent。");
    if (agent.harnessProfile !== "codex") throw new Error("该 Harness 不需要在MicroLink中进行 OAuth 登录。");
    await this.authenticateDefinition(definition, agent, agent.harnessId);
  }

  /**
   * Codex sign-in state lives in the Harness's own CODEX_HOME, so the Harness can
   * start the same device-code flow without borrowing an Agent. The temporary
   * Agent is never persisted; only the shared Harness home changes.
   */
  async authenticateHarness(harnessId: HarnessId): Promise<void> {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== "codex") throw new Error("该 Harness 不需要在MicroLink中进行 OAuth 登录。");
    const definition = this.definitionFromTemplate(agentTemplateForHarness(harness));
    await this.authenticateDefinition(definition, this.configuredAgent(definition), harness.id);
  }

  private async authenticateDefinition(definition: AgentDefinition, agent: AgentConfiguration, harnessId: HarnessId): Promise<void> {
    if (!agent.configured) throw new Error(agent.setupHint || "Harness 尚未配置。");
    const { launch, environment } = this.launchFor(definition);
    // Register per action so a user-defined Harness with the Codex profile can
    // authenticate with its own launch configuration.
    const key = "auth-" + definition.id;
    this.authentication.register(key, new AcpMethodAuthenticationProvider("chat-gpt-device-code", () =>
      this.createAuthenticationConnection(agent, launch, environment, harnessId)));
    await this.authentication.authenticate(key);
  }

  private launchFor(agent: AgentDefinition, session?: { roomId: string; workspace: WorkspaceService }): { launch: LaunchCommand; environment: NodeJS.ProcessEnv } {
    const { launch, error } = this.inspectLaunch(agent, session);
    if (!launch) throw new Error(error || "Agent 尚未配置。");
    return { launch, environment: this.agentEnvironment(agent) };
  }

  private createAuthenticationConnection(agent: AgentConfiguration, launch: LaunchCommand, environment: NodeJS.ProcessEnv, harnessId?: HarnessId): AcpConnection {
    const workspace = this.sessionRuntime.latestWorkspace(this.workspace);
    return new AcpConnection(
      agent,
      "auth-" + randomUUID(),
      launch,
      workspace,
      this.permissions,
      this.communication,
      (event) => {
        // The renderer shows the sign-in URL under the Harness that owns it.
        if (event.type === "auth_url") this.emit(harnessId ? { ...event, harnessId } : event);
      },
      environment,
      (url) => shell.openExternal(url)
    );
  }

  /**
   * dsh's DeepSeek sign-in runs in a temporary `dsh web` profile; Codex uses a
   * device-code flow through its CLI. Both are Harness-level operations: they
   * write the Harness home that ACP sessions already use, not an Agent's state.
   */
  async startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult> {
    const harness = this.requireProfile(harnessId, "deepseek", "只有 DeepSeek Harness 使用 DeepSeek 登录。");
    if (harness.launchMode !== "auto") return this.deepSeekLogin.start(harness);
    const resolved = this.installations.resolveCached(harness);
    if (!resolved.launch || !resolved.installation?.executablePath) {
      throw new Error(resolved.installation?.detail || "DeepSeek Harness was not found on this device.");
    }
    return this.deepSeekLogin.start({
      ...harness,
      launchMode: "manual",
      command: resolved.installation.executablePath,
      args: this.deepseekPatches.effectiveArgs(this.definitionFromTemplate(agentTemplateForHarness(harness)), harness)
    });
  }

  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState {
    return this.deepSeekLogin.state(this.harnesses.get(harnessId));
  }

  cancelDeepSeekLogin(harnessId: HarnessId): void {
    this.deepSeekLogin.cancel(harnessId);
  }

  async startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult> {
    const harness = this.requireProfile(harnessId, "codex", "只有 Codex Harness 使用 Codex 登录。");
    return this.codexLogin.start(harness);
  }

  getCodexLoginState(harnessId: HarnessId): CodexLoginState {
    return this.codexLogin.state(this.harnesses.get(harnessId));
  }

  cancelCodexLogin(harnessId: HarnessId): void {
    this.codexLogin.cancel(harnessId);
  }

  /** Resolves a Harness that a profile-specific action may operate on. */
  private requireProfile(harnessId: HarnessId, profile: HarnessCapabilityProfile, mismatch: string): HarnessConfiguration {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== profile) throw new Error(mismatch);
    return harness;
  }

  async chooseWorkspaceFolders(): Promise<string[] | null> {
    return this.workspace.choosePaths();
  }

  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string> {
    return this.uploads.start(request);
  }

  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): void {
    this.uploads.writeChunk(uploadId, index, chunk);
  }

  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference> {
    return this.uploads.finish(uploadId);
  }

  abortAttachmentUpload(uploadId: string): void {
    this.uploads.abort(uploadId);
  }

  generatedImagePreview(requestedPath: string): Promise<string | null> {
    return this.images.generatedToken(requestedPath);
  }

  /**
   * Preview an image that a chat message references by local path. Paths are
   * validated against every registered workspace folder; the token only carries
   * a realpath captured after that validation.
   */
  workspaceImagePreview(requestedPath: string): Promise<string | null> {
    return this.images.workspaceToken(requestedPath);
  }

  /** Open a workspace file with the operating system's default application. */
  async openWorkspacePath(requestedPath: string): Promise<void> {
    const trustedFile = await resolveWorkspaceFile(this.workspaceRoots(), requestedPath);
    if (!trustedFile) throw new Error("该路径不在当前工作区内，或文件不存在。");
    const error = await shell.openPath(trustedFile);
    if (error) throw new Error(error);
  }

  /** Every folder registered by any workspace, not just the active one. */
  private workspaceRoots(): string[] {
    const roots = new Set<string>(this.workspace.paths);
    try { for (const folder of this.applicationData.getWorkspaceRoots()) roots.add(folder); }
    catch { /* an unreadable database falls back to the active workspace */ }
    return [...roots];
  }

  resolveImagePreview(token: string): Promise<ImagePreviewTarget | null> {
    return this.images.resolve(token);
  }

  copyGeneratedImageToClipboard(requestedPath: string): Promise<void> {
    return this.images.copyGeneratedToClipboard(requestedPath);
  }

  async startCommunication(): Promise<RuntimeStatus["communicationMcp"]> {
    await this.communication.start();
    return this.communication.getStatus();
  }

  async prompt(request: PromptRequest): Promise<{ accepted: true }> {
    return this.conversations.dispatch(request, this.getAgents(), this.collaboration, {
      prepareWorkspace: (turn, attachments) => this.prepareConversationWorkspace(turn, attachments),
      ensureSession: async (turn, agentId) => {
        const agent = this.getAgents().find((candidate) => candidate.id === agentId);
        if (!agent) throw new Error("The selected Agent is no longer configured.");
        return this.sessionRuntime.ensureSession(turn.roomId, agentId, agent);
      },
      flushCollaboration: (roomId, agentId) => this.collaboration.flush(roomId, agentId)
    });
  }

  private async prepareConversationWorkspace(turn: ReturnType<ConversationApplicationService["prepare"]>, attachments: AttachmentReference[]): Promise<void> {
    const { roomId, workspaceId, workspaceFolders, language } = turn;
    const savedAssociations = this.applicationData.getWorkspaceFolderAssociations(workspaceId);
    const workspaceAssociations = savedAssociations
      ?? workspaceFolders.map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder }));
    // Persisted workspace associations are authoritative. The request's local
    // folder projection may lag behind when only remote roots were changed.
    const localFolders = savedAssociations
      ? workspaceAssociations.filter((folder) => folder.kind === "local").map((folder) => folder.path)
      : workspaceFolders;
    if (!workspaceAssociations.length) throw new Error("Add a local or remote folder to this workspace before messaging an Agent.");
    const sessionWorkspace = new WorkspaceService(localFolders);
    if (localFolders.length) await sessionWorkspace.setPaths(localFolders);
    for (const attachment of attachments as AttachmentReference[]) {
      if (!attachment || typeof attachment.name !== "string" || attachment.name.length > 180 || typeof attachment.mimeType !== "string" ||
        typeof attachment.path !== "string" || attachment.path.length > 4096 || (attachment.kind !== "image" && attachment.kind !== "file")) {
        throw new Error("附件引用格式无效。");
      }
      await sessionWorkspace.validateFilePath(attachment.path);
    }
    // Remote roots are part of the Agent's effective workspace context even
    // though ACP can only declare local filesystem paths.
    const workspaceKey = JSON.stringify({ workspaceId, localPaths: sessionWorkspace.paths, workspaceAssociations });
    const previous = this.sessionRuntime.getRoomContext(roomId);
    this.sessionRuntime.setRoomContext(roomId, { workspaceKey, workspaceId, language, workspace: sessionWorkspace, workspaceAssociations });
    if (previous && previous.workspaceKey !== workspaceKey) this.clearRoomRelayState(roomId);
  }

  deleteConversation(roomId: string): void {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) throw new Error("无效的对话 ID。");
    this.sessionRuntime.deleteRoom(roomId);
    this.clearRoomRelayState(roomId);
  }

  cancel(roomId: string): void {
    this.sessionRuntime.cancelRoom(roomId);
  }

  cancelAgent(roomId: string, agentId: AgentId): void {
    this.sessionRuntime.cancelAgent(roomId, agentId);
    this.collaboration.clearAgent(roomId, agentId);
  }

  answerPermission(approvalId: string, optionId: string): void {
    this.permissions.answer(approvalId, optionId);
  }

  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): void {
    this.questions.answer(questionId, action, answer);
  }

  async dispose(): Promise<void> {
    this.images.dispose();
    this.uploads.dispose();
    this.deepSeekLogin.dispose();
    this.codexLogin.dispose();
    this.sessionRuntime.dispose();
    this.questions.dispose();
    await this.communication.dispose();
    this.collaboration.dispose();
    this.permissions.cancelAll();
  }

  /**
   * Environment for an Agent process: the Harness configuration supplies base
   * values and PATH entries, then a capability profile may add the vendor
   * variables that Harness needs to honor MicroLink's per-Agent settings.
   */
  private agentEnvironment(agent: AgentDefinition): NodeJS.ProcessEnv {
    return this.harnessEnvironment(this.harnesses.get(agent.harnessId), agent);
  }

  /** The same environment for any Harness, including an unsaved draft. */
  private harnessEnvironment(harness: HarnessConfiguration | undefined, agent?: Partial<Pick<AgentDefinition, "model" | "reasoningEffort" | "capabilities" | "permission">>): NodeJS.ProcessEnv {
    const environment = buildHarnessEnvironment(harness, agent, {
      runtimePath: this.runtime?.path ?? null,
      codexHomePath: harness ? resolveCodexHome(harness, this.userDataPath).path : this.codexHomePath,
      codexTempPath: this.codexTempPath,
      defaultDshHomePath: harness ? resolveDshAccountHome(harness, this.userDataPath).path : this.defaultDshHomePath
    });
    if (harness?.id === "codex" && !environment.CODEX_PATH) {
      const installation = this.installations.get("codex");
      if (installation?.executablePath) environment.CODEX_PATH = installation.executablePath;
    }
    return environment;
  }

  private async saveSettings(): Promise<void> {
    this.agentSettingsStore.save({
      version: SETTINGS_VERSION,
      workspace: this.workspace.path,
      harnesses: this.getHarnesses(),
      agents: [...this.agentSettings.values()]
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
    return this.sessionRuntime.getAgentStatus(roomId, agentId);
  }

  async deliverCollaborationMessage(input: AgentCollaborationDelivery): Promise<boolean> {
    const { targetAgentId } = input;
    const agent = this.getAgents().find((candidate) => candidate.id === targetAgentId);
    if (!agent?.configured) return false;
    return this.sessionRuntime.deliver(input, agent);
  }

  handleMcpHostExit(registrations: Array<{ roomId: string; agentId: AgentId }>, exitCode: number | null): void {
    this.sessionRuntime.handleHostExit(registrations, exitCode);
  }

  private clearRoomRelayState(roomId: string): void {
    this.collaboration.clearRoom(roomId);
  }
}
