import { app, ClipboardItem, clipboard, shell } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, readdir, realpath, stat, writeFile, copyFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import sharp from "sharp";
import type {
  AcpEvent, AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentRuntimeState, AgentUpdate, AttachmentReference, CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, ExtensionInventory, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot, HarnessVerification, PersistedAppData, PromptRequest, ReasoningEffort, RuntimeStatus, StartAttachmentUploadRequest
} from "../../../shared/types";
import { AGENT_CAPABILITY_OPTIONS, capabilityProfileOf } from "../../../shared/agentCapabilities";
import { PermissionService } from "../PermissionService";
import { WorkspaceService } from "../WorkspaceService";
import { findNodeRuntime, type NodeRuntime } from "../../utils/nodeRuntime";
import { buildLaunchCommand, buildLaunchEnvironment, harnessSearchDirectories, type LaunchCommand } from "../../utils/launchCommand";
import { resolveHarnessDshHome, resolveUserDshHome } from "./dsh/dshHome";
import { AcpConnection } from "./common/AcpConnection";
import { AcpMethodAuthenticationProvider, AgentAuthenticationManager } from "./common/AgentAuthenticationManager";
import {
  agentTemplateForHarness, capabilitiesForHarness, defaultHarnessConfigurations, harnessSignature, isAgentId, isCodexReasoningEffort,
  isHarnessId, isReasoningEffort, normalizeAgentPermission, normalizeHarnessConfiguration, normalizeHarnessList, readSavedSettings, restoreAgentDefinitions,
  verificationFromReport,
  type AgentTemplate, type StoredAgent
} from "./common/HarnessRegistry";
import { probeHarnessConfiguration } from "./common/HarnessProbe";
import { DEEPSEEK_WEB_URL_PATTERN, accountGrantFromCredentials, deepseekWebArgs, isLoopbackWebUrl } from "./dsh/deepseekLogin";
import { parseCodexLogin, stripAnsi } from "./codex/codexLogin";
import { AgentCommunicationServer, type CommunicationAgent } from "./common/AgentCommunicationServer";
import { AppDatabase } from "../AppDatabase";
import { HarnessUsageService } from "../usage/HarnessUsageService";

/** Stored agent settings. Harness name/profile are derived from the Harness registry. */
type AgentDefinition = StoredAgent;

const IMAGE_MIME_TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif"
};

function imageMimeType(filePath: string): string {
  return IMAGE_MIME_TYPES[path.extname(filePath).toLowerCase()] ?? "";
}

/** Reads only the account record's presence and hash; the token stays on disk. */
function readAccountGrant(file: string): { signedIn: boolean; fingerprint: string } {
  try {
    return accountGrantFromCredentials(readFileSync(file, "utf8"));
  } catch {
    return { signedIn: false, fingerprint: "" };
  }
}

const SETTINGS_VERSION = 2;

interface RelayMessage {
  id: string;
  sourceAgentId: AgentId;
  message: string;
  depth: number;
}

/** A temporary dsh web profile serving the DeepSeek sign-in page on loopback. */
interface DeepSeekLoginProcess {
  child: ChildProcessWithoutNullStreams;
  url: string;
  accountFingerprint: string;
  signedIn: boolean;
  updatedAt?: number;
  error?: string;
  poll: NodeJS.Timeout | null;
  timeout: NodeJS.Timeout | null;
}

/** A Codex CLI device-code login waiting for the user to authorize it. */
interface CodexLoginProcess {
  child: ChildProcessWithoutNullStreams;
  url?: string;
  code?: string;
  signedIn: boolean;
  updatedAt?: number;
  error?: string;
  timeout: NodeJS.Timeout | null;
}

const MAX_RELAY_DEPTH = 4;
const MAX_QUEUED_MESSAGES_PER_AGENT = 10;
const MAX_PROMPT_ATTACHMENTS = 12;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_CHUNK_BYTES = 768 * 1024;
const MAX_CONCURRENT_ATTACHMENT_UPLOADS = 4;
const MAX_RESERVED_ATTACHMENT_UPLOAD_BYTES = 40 * 1024 * 1024;
const ATTACHMENT_UPLOAD_TTL_MS = 5 * 60 * 1000;
const MAX_GENERATED_IMAGE_BYTES = 20 * 1024 * 1024;
const GENERATED_IMAGE_TOKEN_TTL_MS = 60 * 60 * 1000;
/** How long a test result may be attached to a save without re-testing. */
const PROBE_RESULT_TTL_MS = 30 * 60 * 1000;

interface AttachmentUploadState extends StartAttachmentUploadRequest {
  chunks: Buffer[];
  nextIndex: number;
  receivedBytes: number;
  expiresAt: number;
}

async function findSkillNames(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > 6) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === "skill.md")) {
      const directoryName = path.basename(directory);
      let name = directoryName;
      try {
        const contents = await readFile(path.join(directory, "SKILL.md"), "utf8");
        name = /^---\s*\r?\n[\s\S]*?^name:\s*["']?([^\r\n"']+)["']?\s*$/m.exec(contents)?.[1]?.trim() || directoryName;
      } catch { /* The directory name remains a useful inventory label. */ }
      found.add(name);
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

async function findCodexPluginNames(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > 5) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name === ".codex-remote-plugin-install.json")) {
      found.add(path.basename(directory));
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

function agentConfigurationSignature(agent: AgentDefinition): string {
  return JSON.stringify({
    id: agent.id,
    harnessId: agent.harnessId,
    name: agent.name,
    role: agent.role,
    description: agent.description,
    instructions: agent.instructions,
    avatar: agent.avatar ?? "",
    isDefault: agent.isDefault,
    model: agent.model,
    reasoningEffort: agent.reasoningEffort ?? "",
    capabilities: agent.capabilities ?? null,
    permission: agent.permission ?? null
  });
}

export class AcpManager {
  readonly workspace: WorkspaceService;
  readonly permissions: PermissionService;
  private readonly runtime: NodeRuntime | null;
  private readonly settingsPath: string;
  private readonly database: AppDatabase;
  private readonly codexHomePath: string;
  private readonly codexTempPath: string;
  private readonly appRoot: string;
  private readonly adapterRoot: string;
  private readonly deepseekPatchTemplatePath: string;
  private readonly deepseekCapabilityPolicyPath: string;
  private readonly defaultDshHomePath: string;
  private readonly harnesses = new Map<HarnessId, HarnessConfiguration>();
  private readonly agentSettings = new Map<AgentId, AgentDefinition>();
  /** Recent connectivity-test results, keyed by launch signature. */
  private readonly probeResults = new Map<string, { verification: HarnessVerification; at: number }>();
  /** Temporary `dsh web` servers used only to complete DeepSeek sign-in. */
  private readonly deepSeekLogins = new Map<HarnessId, DeepSeekLoginProcess>();
  /** Codex CLI device-code logins waiting for browser authorization. */
  private readonly codexLogins = new Map<HarnessId, CodexLoginProcess>();
  private readonly generatedImagePreviews = new Map<string, { path: string; mimeType: string; expiresAt: number }>();
  private readonly workspaceImagePreviews = new Map<string, { path: string; mimeType: string; expiresAt: number }>();
  private readonly attachmentUploads = new Map<string, AttachmentUploadState>();
  private reservedAttachmentUploadBytes = 0;
  private readonly sessions = new Map<string, AcpConnection>();
  private readonly roomWorkspaceKeys = new Map<string, string>();
  private readonly roomWorkspaces = new Map<string, WorkspaceService>();
  private readonly roomUserNames = new Map<string, string>();
  private readonly roomParticipants = new Map<string, Set<AgentId>>();
  private readonly relayQueues = new Map<string, RelayMessage[]>();
  private readonly relayWorkers = new Set<string>();
  private readonly relayDepths = new Map<string, number>();
  private readonly communication: AgentCommunicationServer;
  private readonly authentication = new AgentAuthenticationManager();
  private readonly usage: HarnessUsageService;

  constructor(
    private readonly userDataPath: string,
    private readonly emit: (event: AcpEvent) => void
  ) {
    this.appRoot = app.getAppPath();
    this.adapterRoot = app.isPackaged ? path.join(process.resourcesPath, "app.asar.unpacked") : this.appRoot;
    this.settingsPath = path.join(userDataPath, "settings.json");
    this.database = new AppDatabase(userDataPath);
    this.codexHomePath = path.join(userDataPath, "codex-home");
    this.codexTempPath = path.join(userDataPath, "codex-temp");
    this.deepseekPatchTemplatePath = app.isPackaged
      ? path.join(process.resourcesPath, "dsh-acp.patch.yml")
      : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "dsh-acp.patch.yml");
    this.deepseekCapabilityPolicyPath = app.isPackaged
      ? path.join(process.resourcesPath, "dsh-agent-capability-policy.mjs")
      : path.join(this.appRoot, "src", "main", "services", "acp", "dsh", "dsh-agent-capability-policy.mjs");
    this.defaultDshHomePath = path.join(userDataPath, "dsh-home");
    this.runtime = findNodeRuntime();
    this.usage = new HarnessUsageService({
      userDataPath,
      runtime: this.runtime,
      adapterRoot: this.adapterRoot,
      codexHomePath: this.codexHomePath,
      codexTempPath: this.codexTempPath,
      appRoot: this.appRoot
    });
    const initialWorkspace = app.isPackaged ? app.getPath("documents") : this.appRoot;
    this.workspace = new WorkspaceService(initialWorkspace);
    this.permissions = new PermissionService(emit);
    this.communication = new AgentCommunicationServer({
      listAgents: (roomId, sourceAgentId) => this.listCommunicationAgents(roomId, sourceAgentId),
      sendMessage: (roomId, sourceAgentId, targetAgentId, message) => this.queueAgentMessage(roomId, sourceAgentId, targetAgentId, message)
    });
    for (const harness of defaultHarnessConfigurations()) this.harnesses.set(harness.id, harness);
    for (const agent of this.defaultAgents()) this.agentSettings.set(agent.id, agent);
  }

  async initialize(): Promise<void> {
    await mkdir(this.userDataPath, { recursive: true });
    await mkdir(this.codexHomePath, { recursive: true });
    await mkdir(this.codexTempPath, { recursive: true });

    let savedSettings: unknown = null;
    let savedWorkspace = "";
    const databaseSettings = this.database.loadAgentSettings();
    if (databaseSettings.initialized) {
      savedSettings = databaseSettings.settings;
      savedWorkspace = databaseSettings.workspacePath;
    } else {
      try {
        const legacy = JSON.parse(await readFile(this.settingsPath, "utf8")) as Record<string, unknown>;
        savedSettings = legacy;
        savedWorkspace = typeof legacy.workspace === "string" ? legacy.workspace : "";
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Could not migrate legacy MicroLink settings:", error);
      }
    }
    if (savedWorkspace && existsSync(savedWorkspace)) {
      await this.workspace.setPath(savedWorkspace).catch(() => undefined);
    }

    const { harnesses, legacyAgents } = readSavedSettings(savedSettings);
    this.harnesses.clear();
    for (const harness of harnesses) this.harnesses.set(harness.id, harness);

    if (legacyAgents) {
      this.agentSettings.clear();
      this.restoreAgents(legacyAgents);
    }
    await this.prepareDeepSeekHome();
    await this.saveSettings();
    await this.writeDeepSeekModelPatches();
  }

  /** The first Harness that uses MicroLink's DeepSeek capability profile. */
  private deepseekHarness(): HarnessConfiguration | undefined {
    return [...this.harnesses.values()].find((harness) => capabilityProfileOf(harness.capabilityProfile) === "deepseek");
  }

  /**
   * Keeps MicroLink's dsh state inside its own data directory, mirroring
   * CODEX_HOME. The user's account token is copied once because dsh has no
   * interactive login in this version, and the harness rewrites the file
   * atomically, so linking to the original would fail on the next write.
   */
  private async prepareDeepSeekHome(): Promise<void> {
    const harness = this.deepseekHarness();
    if (!harness) return;
    const dshHome = resolveHarnessDshHome(harness, this.userDataPath);
    try {
      await mkdir(dshHome, { recursive: true });
    } catch (error) {
      console.warn("Could not create the DeepSeek Harness data directory:", error);
      return;
    }
    if (dshHome !== this.defaultDshHomePath) return;
    const target = path.join(dshHome, ".credentials.yaml");
    if (existsSync(target)) return;
    const source = path.join(resolveUserDshHome(), ".credentials.yaml");
    if (!existsSync(source)) {
      console.info("DeepSeek Harness has no account credentials to import; the user has to sign in with the Harness once.");
      return;
    }
    try {
      await copyFile(source, target);
      console.info("Imported DeepSeek Harness credentials into the MicroLink data directory.");
    } catch (error) {
      console.warn("Could not import DeepSeek Harness credentials:", error);
    }
  }

  private restoreAgents(entries: unknown[]): void {
    for (const agent of restoreAgentDefinitions(entries, [...this.harnesses.values()], this.defaultTemplates())) {
      this.agentSettings.set(agent.id, agent);
    }
  }

  loadAppData(): PersistedAppData | null {
    return this.database.loadAppData();
  }

  saveAppData(data: PersistedAppData): void {
    if (!data || !Array.isArray(data.workspaces) || !Array.isArray(data.conversations) || !data.userProfile || typeof data.userProfile.name !== "string" || typeof data.userProfile.avatar !== "string") {
      throw new Error("应用数据格式无效，未保存。");
    }
    this.database.saveAppData(data);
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

  private modelPatchPath(id: AgentId): string {
    return path.join(this.userDataPath, `dsh-acp-${id}.user.patch.yml`);
  }

  /**
   * Applies the optional vendor launch customization advertised by a capability
   * profile. Everything else comes from the Harness configuration itself.
   */
  private effectiveArgs(agent: AgentDefinition, harness: HarnessConfiguration, session?: { roomId: string; workspace: WorkspaceService }): string[] {
    const args = [...harness.args];
    if (capabilityProfileOf(harness.capabilityProfile) !== "deepseek") return args;
    if (!args.includes("--profile")) return args;
    const patchPath = session ? this.writeDeepSeekSessionPatch(agent, session.workspace, session.roomId) : this.modelPatchPath(agent.id);
    // Only reference a patch file MicroLink actually generated for this agent.
    // A user-provided --patch value stays untouched.
    if (!existsSync(patchPath)) return args;
    const index = args.indexOf("--patch");
    if (index >= 0 && index + 1 < args.length) args[index + 1] = patchPath;
    else args.push("--patch", patchPath);
    return args;
  }

  /**
   * dsh's own `workspace-write` grants the session cwd plus
   * `sandbox-policy.additionalWritableRoots`. Writing that list per session is
   * what turns "workspace folders" into per-directory write permissions.
   */
  private writeDeepSeekSessionPatch(agent: AgentDefinition, workspace: WorkspaceService, roomId: string): string {
    const basePath = this.modelPatchPath(agent.id);
    if (!existsSync(basePath)) return basePath;
    const permission = agent.permission ?? { mode: "workspace-write" as const, readOnlyFolders: [] };
    const primary = path.resolve(workspace.path);
    const readOnly = new Set(permission.readOnlyFolders.map((folder) => path.resolve(folder)));
    const extraRoots = workspace.paths
      .map((folder) => path.resolve(folder))
      .filter((folder) => folder !== primary && !readOnly.has(folder));
    if (permission.mode !== "workspace-write" || !extraRoots.length) return basePath;
    const patch = readFileSync(basePath, "utf8").trimEnd() +
      `\n- id: sandbox-policy\n  config:\n    additionalWritableRoots:\n${extraRoots.map((folder) => `      - ${JSON.stringify(folder)}`).join("\n")}\n`;
    const sessionPath = path.join(this.userDataPath, `dsh-acp-${agent.id}-${roomId}.user.patch.yml`);
    writeFileSync(sessionPath, patch, "utf8");
    return sessionPath;
  }

  private harnessSearchPaths(): string[] {
    return harnessSearchDirectories([
      path.join(this.appRoot, "node_modules", ".bin"),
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
    if (/^node(?:\.exe)?$/i.test(harness.command.trim())) {
      const entry = harness.args[0];
      if (!entry) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」以 node 启动，但没有提供入口脚本参数。` };
      }
      if (path.isAbsolute(entry) && !existsSync(entry)) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」的入口脚本不存在：${entry}` };
      }
    }
    const resolution = buildLaunchCommand(
      { ...harness, args: this.effectiveArgs(agent, harness, session) },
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
    return [...this.harnesses.values()].map((harness) => ({ ...harness, args: [...harness.args], env: { ...harness.env } }));
  }

  getAgents(): AgentConfiguration[] {
    return [...this.agentSettings.values()].map((agent) => this.configuredAgent(agent));
  }

  getStatus(): RuntimeStatus {
    const live = {} as Record<string, AgentRuntimeState>;
    for (const agent of this.agentSettings.values()) {
      const sessions = [...this.sessions.values()]
        .filter((session) => session.agentId === agent.id)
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
      protocol: "ACP v1",
      workspace: this.workspace.path,
      nodeVersion: this.runtime?.version ?? null,
      harnesses: this.getHarnesses(),
      agents: this.getAgents(),
      agentTemplates: this.defaultTemplates().map((agent) => this.configuredAgent(agent)),
      live,
      communicationMcp: this.communication.getStatus()
    };
  }

  async getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot> {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    const profile = capabilityProfileOf(harness.capabilityProfile);
    if (profile !== "codex" && profile !== "deepseek") {
      return { harnessId, status: "notSupported", checkedAt: Date.now() };
    }
    const snapshot = await this.usage.read(profile);
    return { ...snapshot, harnessId };
  }

  hasDeepSeekUsageApiKey(): boolean {
    return this.usage.hasDeepSeekApiKey();
  }

  saveDeepSeekUsageApiKey(apiKey: string): Promise<void> {
    return this.usage.saveDeepSeekApiKey(apiKey);
  }

  async getExtensionInventory(): Promise<ExtensionInventory> {
    const usesCodex = [...this.harnesses.values()].some((harness) => capabilityProfileOf(harness.capabilityProfile) === "codex");
    const usesDeepSeek = [...this.harnesses.values()].some((harness) => capabilityProfileOf(harness.capabilityProfile) === "deepseek");
    if (!usesCodex && !usesDeepSeek) return {};

    const codexSkills = usesCodex ? await findSkillNames(path.join(this.codexHomePath, "skills")) : [];
    const codexPlugins = usesCodex ? await findCodexPluginNames(path.join(this.codexHomePath, "plugins", "cache")) : [];
    const codexMcpServers = usesCodex ? await this.readCodexMcpServerNames() : [];
    let deepseekPlugins: string[] = [];
    if (usesDeepSeek) {
      const deepseekHarness = this.deepseekHarness();
      const dshHome = deepseekHarness ? resolveHarnessDshHome(deepseekHarness, this.userDataPath) : resolveUserDshHome();
      try {
        const manifest = JSON.parse(await readFile(path.join(dshHome, "profiles", "acp", "package.json"), "utf8")) as {
          dsh?: { profile?: { bundles?: unknown } };
        };
        const bundles = manifest.dsh?.profile?.bundles;
        if (Array.isArray(bundles)) {
          deepseekPlugins = [...new Set(bundles.filter((entry): entry is string => typeof entry === "string" && entry.length <= 180))];
        }
      } catch { /* An uninitialized DeepSeek profile has no readable bundle inventory yet. */ }
    }

    const inventory: ExtensionInventory = {};
    for (const harness of this.harnesses.values()) {
      const profile = capabilityProfileOf(harness.capabilityProfile);
      if (profile === "codex") {
        inventory[harness.id] = {
          mcpServers: codexMcpServers,
          skills: codexSkills,
          plugins: codexPlugins,
          notes: {
            mcpServers: codexMcpServers.length ? "codexMcpSource" : "codexMcpEmpty",
            skills: codexSkills.length ? "codexSkillsSource" : "codexSkillsEmpty",
            plugins: codexPlugins.length ? "codexPluginsSource" : "codexPluginsEmpty"
          }
        };
      } else if (profile === "deepseek") {
        inventory[harness.id] = {
          mcpServers: [],
          skills: [],
          plugins: deepseekPlugins,
          notes: {
            mcpServers: "deepseekMcpSource",
            skills: "deepseekSkillsUnavailable",
            plugins: deepseekPlugins.length ? "deepseekProfileBundles" : "deepseekPluginsEmpty"
          }
        };
      }
    }
    return inventory;
  }

  private async readCodexMcpServerNames(): Promise<string[]> {
    const names = new Set<string>();
    const config = process.env.CODEX_CONFIG;
    if (config) {
      try {
        const parsed = JSON.parse(config) as { mcp_servers?: unknown };
        const servers = parsed.mcp_servers;
        if (servers && typeof servers === "object" && !Array.isArray(servers)) {
          for (const id of Object.keys(servers)) names.add(id);
        }
      } catch { /* Invalid optional overrides are handled by Codex itself. */ }
    }
    try {
      const contents = await readFile(path.join(this.codexHomePath, "config.toml"), "utf8");
      let inServerTable = false;
      for (const line of contents.split(/\r?\n/)) {
        const header = /^\s*\[\[?mcp_servers(?:\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)))?\]\]?\s*(?:#.*)?$/.exec(line);
        if (header) {
          inServerTable = true;
          const id = header[1] ?? header[2] ?? header[3];
          if (id) names.add(id);
          continue;
        }
        if (/^\s*\[/.test(line)) { inServerTable = false; continue; }
        if (inServerTable) {
          const declaredName = /^\s*name\s*=\s*["']([^"']+)["']/.exec(line)?.[1];
          if (declaredName) names.add(declaredName);
        }
      }
    } catch { /* A missing Codex config is a valid empty inventory. */ }
    return [...names].sort((left, right) => left.localeCompare(right));
  }

  async configureAgents(updates: AgentUpdate[]): Promise<AgentConfiguration[]> {
    const templates = this.defaultTemplates();
    if (!Array.isArray(updates) || updates.length > 32) throw new Error("Agent 数量须在 0 到 32 个之间。");
    if (new Set(updates.map((update) => update.id)).size !== updates.length) throw new Error("Agent ID 不能重复。");
    if (updates.filter((update) => update.isDefault).length > 1) throw new Error("只能设置一个默认 Agent。");
    for (const update of updates) {
      if (!isAgentId(update.id) || !isHarnessId(update.harnessId)) throw new Error("Agent ID 或 Harness 关联无效。");
      const harness = this.harnesses.get(update.harnessId);
      if (!harness) throw new Error("Agent 关联的 Harness 配置不存在，请先保存 Harness 配置。");
      const profile = capabilityProfileOf(harness.capabilityProfile);
      if (typeof update.name !== "string" || !update.name.trim() || update.name.length > 60 || typeof update.role !== "string" || !update.role.trim() || update.role.length > 100 || typeof update.description !== "string" || update.description.length > 1000) throw new Error("Agent 名称、角色或简介格式无效。");
      if (update.instructions !== undefined && (typeof update.instructions !== "string" || update.instructions.length > 20000)) {
        throw new Error("Agent 提示词必须是文本，最多 20000 个字符。");
      }
      if (update.avatar !== undefined && (typeof update.avatar !== "string" || update.avatar.length > 1_500_000 || (update.avatar && !/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(update.avatar)))) throw new Error("Agent 头像格式无效或超过大小限制。");
      if (typeof update.model !== "string" || update.model.length > 180 || /[\r\n\0]/.test(update.model)) {
        throw new Error("底层模型 ID 必须是单行文本，最多 180 个字符。");
      }
      if (update.reasoningEffort !== undefined && (!isReasoningEffort(update.reasoningEffort) || (profile === "codex" && !isCodexReasoningEffort(update.reasoningEffort)))) throw new Error("推理档位无效。");
      if (update.permission !== undefined) {
        const permission = update.permission;
        if (!permission || !["read-only", "workspace-write", "danger-full-access"].includes(permission.mode)) throw new Error("Agent 权限模式无效。");
        if (!Array.isArray(permission.readOnlyFolders) || permission.readOnlyFolders.length > 32 ||
          permission.readOnlyFolders.some((folder) => typeof folder !== "string" || !folder.trim() || folder.length > 4096)) {
          throw new Error("Agent 只读目录配置无效。");
        }
      }
      if (update.capabilities !== undefined) {
        const allowed = AGENT_CAPABILITY_OPTIONS[profile];
        if (!update.capabilities || !["preset", "custom"].includes(update.capabilities.mode)) throw new Error("Agent 能力配置无效。");
        for (const category of ["tools", "mcpServers", "skills", "plugins"] as const) {
          const values = update.capabilities[category];
          const validIds = new Set(allowed[category].map(({ id }) => id));
          if (!Array.isArray(values) || values.length > 300 || values.some((id) => typeof id !== "string" || !validIds.has(id))) {
            throw new Error(`Agent ${category} 配置包含不支持的选项。`);
          }
        }
        const mcpTools = update.capabilities.mcpTools;
        if (!mcpTools || typeof mcpTools !== "object" || Array.isArray(mcpTools)) throw new Error("Agent MCP 工具配置无效。");
        for (const [serverId, values] of Object.entries(mcpTools)) {
          const server = allowed.mcpServers.find(({ id }) => id === serverId);
          const validToolIds = new Set(server?.tools?.map(({ id }) => id) ?? []);
          if (!server || !Array.isArray(values) || values.length > 300 || values.some((id) => typeof id !== "string" || !validToolIds.has(id))) {
            throw new Error(`Agent MCP 服务器 ${serverId} 的工具配置包含不支持的选项。`);
          }
        }
      }
    }
    const nextSettings = new Map<AgentId, AgentDefinition>();
    for (const update of updates) {
      const old = this.agentSettings.get(update.id);
      const harness = this.harnesses.get(update.harnessId)!;
      const base = templates.find((agent) => agent.id === update.id) ?? agentTemplateForHarness(harness);
      nextSettings.set(update.id, {
        id: update.id,
        harnessId: update.harnessId,
        name: update.name.trim(),
        role: update.role.trim(),
        description: update.description,
        instructions: update.instructions ?? old?.instructions ?? base.instructions,
        avatar: update.avatar ?? old?.avatar ?? "",
        isDefault: Boolean(update.isDefault),
        model: update.model.trim(),
        reasoningEffort: update.reasoningEffort ?? old?.reasoningEffort ?? base.reasoningEffort ?? "",
        capabilities: capabilitiesForHarness(update.capabilities ?? old?.capabilities, harness),
        permission: normalizeAgentPermission(update.permission ?? old?.permission)
      });
    }
    for (const [id, current] of this.agentSettings) {
      const next = nextSettings.get(id);
      if (!next || agentConfigurationSignature(current) !== agentConfigurationSignature(next)) this.disposeAgentSessions(id);
    }
    this.agentSettings.clear();
    for (const [id, agent] of nextSettings) this.agentSettings.set(id, agent);
    await this.writeDeepSeekModelPatches();
    await this.saveSettings();
    return this.getAgents();
  }

  async configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    if (!Array.isArray(harnesses) || !harnesses.length) throw new Error("至少需要保留一个 Harness 配置。");
    if (harnesses.length > 16) throw new Error("Harness 配置数量不能超过 16 个。");
    const normalized = normalizeHarnessList(harnesses).map((harness) => {
      // Verification is owned by the main process; a renderer copy is ignored.
      const { verification: _untrusted, ...rest } = harness;
      const verification = this.verificationFor(rest);
      return verification ? { ...rest, verification } : rest;
    });
    if (normalized.length !== harnesses.length) throw new Error("Harness 配置格式无效，或存在重复的 ID。");
    const ids = new Set(normalized.map((harness) => harness.id));
    for (const agent of this.agentSettings.values()) {
      if (!ids.has(agent.harnessId)) throw new Error(`Harness 仍被 Agent「${agent.name}」使用。请先删除或迁移该 Agent。`);
    }

    const changed = new Set<HarnessId>();
    for (const harness of normalized) {
      const previous = this.harnesses.get(harness.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(harness)) changed.add(harness.id);
    }
    for (const id of this.harnesses.keys()) if (!ids.has(id)) changed.add(id);
    // A running sign-in page belongs to the launch configuration it started with.
    for (const id of changed) {
      this.stopDeepSeekLogin(id);
      this.stopCodexLogin(id);
    }

    this.harnesses.clear();
    for (const harness of normalized) this.harnesses.set(harness.id, harness);
    for (const agent of this.agentSettings.values()) {
      const harness = this.harnesses.get(agent.harnessId);
      if (!harness) continue;
      agent.capabilities = capabilitiesForHarness(agent.capabilities, harness);
      if (changed.has(agent.harnessId)) this.disposeAgentSessions(agent.id);
    }
    await this.writeDeepSeekModelPatches();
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
    const report = await probeHarnessConfiguration({
      harness,
      workspace: this.workspace.path,
      searchDirectories: this.harnessSearchPaths(),
      nodeRuntimePath: this.runtime?.path ?? null,
      environment: this.harnessEnvironment(harness)
    });
    const signature = harnessSignature(harness);
    const verification = verificationFromReport(report);
    this.probeResults.set(signature, { verification, at: Date.now() });
    if (this.probeResults.size > 32) {
      const oldest = [...this.probeResults.entries()].sort((left, right) => left[1].at - right[1].at)[0];
      if (oldest) this.probeResults.delete(oldest[0]);
    }
    // Only an existing, identical saved configuration may be marked as tested.
    const saved = this.harnesses.get(harness.id);
    if (saved && harnessSignature(saved) === signature) {
      this.harnesses.set(harness.id, { ...saved, verification });
      await this.saveSettings();
    }
    return report;
  }

  private verificationFor(harness: HarnessConfiguration): HarnessVerification | undefined {
    const signature = harnessSignature(harness);
    const cached = this.probeResults.get(signature);
    if (cached && Date.now() - cached.at <= PROBE_RESULT_TTL_MS) return cached.verification;
    const previous = this.harnesses.get(harness.id);
    if (previous && previous.verification && harnessSignature(previous) === signature) return previous.verification;
    return undefined;
  }

  async listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog> {
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agent.configured) throw new Error(agent?.setupHint || "Agent 尚未配置。");
    const requestedModel = modelOverride?.trim();
    const current = [...this.sessions.values()].find((session) => session.agentId === agentId &&
      (session.status === "online" || session.status === "busy" || session.status === "connecting"));
    if (current && (requestedModel === undefined || requestedModel === agent.model)) {
      await current.start();
      return current.getModelCatalog();
    }
    const { launch, environment } = this.launchFor(agent);

    const workspace = [...this.roomWorkspaces.values()].pop() ?? this.workspace;
    const probeAgent = requestedModel === undefined ? agent : { ...agent, model: requestedModel };
    const probe = new AcpConnection(
      probeAgent,
      "model-catalog-" + randomUUID(),
      launch,
      workspace,
      this.permissions,
      this.communication,
      () => undefined,
      requestedModel === undefined ? environment : this.agentEnvironment(probeAgent)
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
    const current = [...this.sessions.values()].find((session) => session.agentId === agentId &&
      (session.status === "online" || session.status === "busy" || session.status === "connecting"));
    if (current) {
      await current.start();
      return current.getCapabilities();
    }
    const { launch, environment } = this.launchFor(agent);
    const workspace = [...this.roomWorkspaces.values()].pop() ?? this.workspace;
    const probe = new AcpConnection(
      agent,
      "capabilities-" + randomUUID(),
      launch,
      workspace,
      this.permissions,
      this.communication,
      () => undefined,
      environment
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
    const workspace = [...this.roomWorkspaces.values()].pop() ?? this.workspace;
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
      environment
    );
  }

  /**
   * dsh's ACP profile advertises no auth method: its DeepSeek sign-in is a
   * browser flow owned by the Host web UI. Booting the same Harness under the
   * `web` profile on loopback lets the user sign in with dsh's own page; the
   * grant is written to the Harness DSH_HOME that ACP sessions already use.
   */
  async startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult> {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== "deepseek") throw new Error("只有 DeepSeek Harness 使用 DeepSeek 登录。");
    if (harness.cwd && !existsSync(harness.cwd)) throw new Error(`Harness 的工作目录不存在：${harness.cwd}`);
    const args = deepseekWebArgs(harness.args);
    this.stopDeepSeekLogin(harnessId);

    const resolution = buildLaunchCommand({ ...harness, args }, {
      searchDirectories: this.harnessSearchPaths(),
      baseDirectory: harness.cwd || this.appRoot,
      nodeRuntimePath: this.runtime?.path ?? null
    });
    if (!resolution.launch) throw new Error(resolution.error);
    const launch = resolution.launch;
    if (harness.cwd) launch.cwd = harness.cwd;
    const credentialsPath = path.join(resolveHarnessDshHome(harness, this.userDataPath), ".credentials.yaml");
    const initial = readAccountGrant(credentialsPath);

    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd || this.workspace.path,
      env: this.harnessEnvironment(harness),
      windowsHide: true,
      windowsVerbatimArguments: launch.windowsVerbatimArguments,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });

    let url: string;
    try {
      url = await new Promise<string>((resolve, reject) => {
        let buffer = "";
        let settled = false;
        const finish = (action: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          child.stdout.off("data", onData);
          action();
        };
        // A first boot builds the web profile, which can take a while.
        const timer = setTimeout(() => finish(() => reject(new Error(stderr.trim() || "启动 DeepSeek 登录界面超时。"))), 90_000);
        const onData = (chunk: string) => {
          buffer = (buffer + chunk).slice(-8000);
          const match = DEEPSEEK_WEB_URL_PATTERN.exec(buffer);
          if (match) finish(() => resolve(match[1]));
        };
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", onData);
        child.once("error", (error) => finish(() => reject(error)));
        child.once("close", (code) => finish(() => reject(new Error(
          `DeepSeek 登录界面已退出${code === null ? "" : `（退出码 ${code}）`}${stderr.trim() ? `：${stderr.trim()}` : ""}`
        ))));
      });
    } catch (error) {
      this.terminateLoginProcess(child);
      throw error;
    }
    if (!isLoopbackWebUrl(url)) {
      this.terminateLoginProcess(child);
      throw new Error("DeepSeek 登录界面返回了非本机地址，已取消。");
    }

    const entry: DeepSeekLoginProcess = {
      child,
      url,
      accountFingerprint: initial.fingerprint,
      signedIn: initial.signedIn,
      poll: null,
      timeout: null
    };
    entry.poll = setInterval(() => {
      const snapshot = readAccountGrant(credentialsPath);
      if (snapshot.signedIn && snapshot.fingerprint !== entry.accountFingerprint) {
        entry.accountFingerprint = snapshot.fingerprint;
        entry.signedIn = true;
        entry.updatedAt = Date.now();
      }
    }, 1500);
    entry.timeout = setTimeout(() => this.stopDeepSeekLogin(harnessId), 10 * 60 * 1000);
    child.once("close", (code) => {
      if (this.deepSeekLogins.get(harnessId) !== entry) return;
      if (entry.poll) clearInterval(entry.poll);
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.error = `登录界面已退出${code === null ? "" : `（退出码 ${code}）`}。`;
    });
    this.deepSeekLogins.set(harnessId, entry);
    return { url };
  }

  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState {
    const entry = this.deepSeekLogins.get(harnessId);
    if (!entry) {
      // No temporary page is running: report the stored grant so the dialog can
      // say whether signing in is still needed.
      const harness = this.harnesses.get(harnessId);
      const signedIn = harness && capabilityProfileOf(harness.capabilityProfile) === "deepseek"
        ? readAccountGrant(path.join(resolveHarnessDshHome(harness, this.userDataPath), ".credentials.yaml")).signedIn
        : false;
      return { running: false, signedIn };
    }
    return {
      running: entry.child.exitCode === null,
      signedIn: entry.signedIn,
      url: entry.url,
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
      ...(entry.error ? { error: entry.error } : {})
    };
  }

  cancelDeepSeekLogin(harnessId: HarnessId): void {
    this.stopDeepSeekLogin(harnessId);
  }

  private stopDeepSeekLogin(harnessId: HarnessId): void {
    const entry = this.deepSeekLogins.get(harnessId);
    if (!entry) return;
    this.deepSeekLogins.delete(harnessId);
    if (entry.poll) clearInterval(entry.poll);
    if (entry.timeout) clearTimeout(entry.timeout);
    this.terminateLoginProcess(entry.child);
  }

  private terminateLoginProcess(child: ChildProcessWithoutNullStreams): void {
    const pid = child.pid;
    if (process.platform === "win32" && pid) {
      try {
        spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${pid} /T /F`], {
          windowsHide: true,
          stdio: "ignore",
          timeout: 5000
        });
      } catch { /* the process may already be gone */ }
    }
    try { child.stdin.end(); } catch { /* already closed */ }
    try { child.kill(); } catch { /* already closed */ }
  }

  /**
   * Codex sign-in always starts a fresh device-code flow through the Codex CLI,
   * so the button opens a browser window even when the account is already
   * connected. The ACP `authenticate` method returns silently in that case,
   * which made the previous button look dead.
   */
  async startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult> {
    const harness = this.harnesses.get(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== "codex") throw new Error("只有 Codex Harness 使用 Codex 登录。");
    if (harness.cwd && !existsSync(harness.cwd)) throw new Error(`Harness 的工作目录不存在：${harness.cwd}`);
    this.stopCodexLogin(harnessId);

    const environment = this.harnessEnvironment(harness);
    const runtime = this.runtime?.path ?? null;
    const bundledEntry = path.join(this.adapterRoot, "node_modules", "@openai", "codex", "bin", "codex.js");
    const external = environment.CODEX_PATH && existsSync(environment.CODEX_PATH) ? environment.CODEX_PATH : "";
    const resolution = runtime && existsSync(bundledEntry)
      ? buildLaunchCommand({ ...harness, command: "node", args: [bundledEntry, "login", "--device-auth"] }, {
        searchDirectories: this.harnessSearchPaths(),
        baseDirectory: harness.cwd || this.appRoot,
        nodeRuntimePath: runtime
      })
      : external
        ? buildLaunchCommand({ ...harness, command: external, args: ["login", "--device-auth"] }, {
          searchDirectories: this.harnessSearchPaths(),
          baseDirectory: harness.cwd || this.appRoot,
          nodeRuntimePath: runtime
        })
        : null;
    if (!resolution) throw new Error("找不到 Codex CLI，无法开始登录。请确认 Codex 已安装，或在 Harness 环境变量中设置 CODEX_PATH。");
    if (!resolution.launch) throw new Error(resolution.error);
    const launch = resolution.launch;
    if (harness.cwd) launch.cwd = harness.cwd;

    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd || this.workspace.path,
      env: environment,
      windowsHide: true,
      windowsVerbatimArguments: launch.windowsVerbatimArguments,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });

    const entry: CodexLoginProcess = { child, signedIn: false, timeout: null };
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer = (buffer + chunk).slice(-64_000);
      const parsed = parseCodexLogin(buffer);
      if (parsed.code && entry.code !== parsed.code) entry.code = parsed.code;
      if (!entry.url && parsed.url) entry.url = parsed.url;
    });
    child.once("error", (error) => {
      if (this.codexLogins.get(harnessId) !== entry) return;
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.error = error.message;
    });
    child.once("close", (code) => {
      if (this.codexLogins.get(harnessId) !== entry) return;
      if (entry.timeout) clearTimeout(entry.timeout);
      if (code === 0) {
        entry.signedIn = true;
        entry.updatedAt = Date.now();
      } else {
        entry.error = `Codex 登录未完成${code === null ? "" : `（退出码 ${code}）`}${stderr.trim() ? `：${stripAnsi(stderr).trim()}` : ""}`;
      }
    });
    entry.timeout = setTimeout(() => {
      if (this.codexLogins.get(harnessId) !== entry) return;
      entry.error = "Codex 登录超时，请重新开始。";
      this.terminateLoginProcess(child);
    }, 15 * 60 * 1000);
    this.codexLogins.set(harnessId, entry);
    // The in-app browser loads `url` as soon as the CLI prints it; the code
    // follows through the state poll so the card can show it.
    return { started: true };
  }

  getCodexLoginState(harnessId: HarnessId): CodexLoginState {
    const entry = this.codexLogins.get(harnessId);
    const signedIn = this.codexSignedIn(harnessId);
    if (!entry) return { running: false, signedIn };
    return {
      running: entry.child.exitCode === null,
      signedIn: entry.signedIn || signedIn,
      ...(entry.url ? { url: entry.url } : {}),
      ...(entry.code ? { code: entry.code } : {}),
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
      ...(entry.error ? { error: entry.error } : {})
    };
  }

  cancelCodexLogin(harnessId: HarnessId): void {
    this.stopCodexLogin(harnessId);
  }

  private stopCodexLogin(harnessId: HarnessId): void {
    const entry = this.codexLogins.get(harnessId);
    if (!entry) return;
    this.codexLogins.delete(harnessId);
    if (entry.timeout) clearTimeout(entry.timeout);
    this.terminateLoginProcess(entry.child);
  }

  /** `auth.json` in the Harness Codex home is Codex's own signed-in marker. */
  private codexSignedIn(harnessId: HarnessId): boolean {
    const harness = this.harnesses.get(harnessId);
    if (!harness || capabilityProfileOf(harness.capabilityProfile) !== "codex") return false;
    const configured = Object.entries(harness.env).find(([key]) => key.toUpperCase() === "CODEX_HOME")?.[1]?.trim();
    const home = configured || process.env.CODEX_HOME || this.codexHomePath;
    return existsSync(path.join(home, "auth.json"));
  }

  async chooseWorkspaceFolders(): Promise<string[] | null> {
    return this.workspace.choosePaths();
  }

  async startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string> {
    this.expireAttachmentUploads();
    if (!request || !Array.isArray(request.workspaceFolders) || request.workspaceFolders.length < 1 || request.workspaceFolders.length > 32 ||
      request.workspaceFolders.some((folder) => typeof folder !== "string" || folder.length > 4096) || typeof request.name !== "string" || request.name.length > 512 ||
      typeof request.mimeType !== "string" || request.mimeType.length > 160 || !Number.isSafeInteger(request.byteSize) || request.byteSize < 1 || request.byteSize > MAX_ATTACHMENT_BYTES) {
      throw new Error("附件格式无效或超过 20 MB 限制。");
    }
    if (this.attachmentUploads.size >= MAX_CONCURRENT_ATTACHMENT_UPLOADS || this.reservedAttachmentUploadBytes + request.byteSize > MAX_RESERVED_ATTACHMENT_UPLOAD_BYTES) {
      throw new Error("同时上传的附件过多，请稍后重试。");
    }
    const workspace = new WorkspaceService(request.workspaceFolders);
    await workspace.setPaths(request.workspaceFolders);
    const uploadId = randomUUID();
    this.attachmentUploads.set(uploadId, {
      ...request,
      chunks: [],
      nextIndex: 0,
      receivedBytes: 0,
      expiresAt: Date.now() + ATTACHMENT_UPLOAD_TTL_MS
    });
    this.reservedAttachmentUploadBytes += request.byteSize;
    return uploadId;
  }

  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): void {
    this.expireAttachmentUploads();
    const upload = this.attachmentUploads.get(uploadId);
    if (!upload || !Number.isSafeInteger(index) || index !== upload.nextIndex || !ArrayBuffer.isView(chunk) || chunk.byteLength < 1 || chunk.byteLength > MAX_ATTACHMENT_CHUNK_BYTES) {
      throw new Error("附件分块上传无效或已过期。");
    }
    if (upload.receivedBytes + chunk.byteLength > upload.byteSize) throw new Error("附件分块大小超过声明的文件大小。");
    upload.chunks.push(Buffer.from(chunk));
    upload.receivedBytes += chunk.byteLength;
    upload.nextIndex += 1;
    upload.expiresAt = Date.now() + ATTACHMENT_UPLOAD_TTL_MS;
  }

  async finishAttachmentUpload(uploadId: string): Promise<AttachmentReference> {
    const upload = this.attachmentUploads.get(uploadId);
    if (!upload) throw new Error("附件上传已过期，请重新添加。");
    this.releaseAttachmentUpload(uploadId);
    if (upload.receivedBytes !== upload.byteSize || upload.chunks.length === 0) throw new Error("附件尚未完整上传，请重试。");
    const bytes = Buffer.concat(upload.chunks, upload.byteSize);
    if (bytes.length !== upload.byteSize) throw new Error("附件大小校验失败。");
    const workspace = new WorkspaceService(upload.workspaceFolders);
    await workspace.setPaths(upload.workspaceFolders);
    const originalName = path.basename(upload.name).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 120) || "attachment";
    const attachmentDirectory = path.join(workspace.path, ".microlink", "attachments");
    await mkdir(attachmentDirectory, { recursive: true });
    const savedPath = path.join(attachmentDirectory, `${randomUUID()}-${originalName}`);
    await workspace.writeBinaryFile(savedPath, bytes);
    return {
      name: originalName,
      mimeType: upload.mimeType.trim() || "application/octet-stream",
      path: savedPath,
      kind: upload.mimeType.toLowerCase().startsWith("image/") ? "image" : "file"
    };
  }

  abortAttachmentUpload(uploadId: string): void {
    this.releaseAttachmentUpload(uploadId);
  }

  async generatedImagePreview(requestedPath: string): Promise<string | null> {
    const generatedImagesRoot = path.join(this.codexHomePath, "generated_images");
    let trustedRoot: string;
    let trustedFile: string;
    try {
      [trustedRoot, trustedFile] = await Promise.all([realpath(generatedImagesRoot), realpath(requestedPath)]);
    } catch {
      return null;
    }
    const relativePath = path.relative(trustedRoot, trustedFile);
    if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) return null;

    const mimeTypeByExtension: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".avif": "image/avif"
    };
    const mimeType = mimeTypeByExtension[path.extname(trustedFile).toLowerCase()];
    if (!mimeType) return null;
    try {
      const fileStat = await stat(trustedFile);
      if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_GENERATED_IMAGE_BYTES) return null;
      const now = Date.now();
      for (const [token, entry] of this.generatedImagePreviews) {
        if (entry.expiresAt <= now) this.generatedImagePreviews.delete(token);
      }
      while (this.generatedImagePreviews.size >= 512) {
        const oldest = this.generatedImagePreviews.keys().next().value;
        if (!oldest) break;
        this.generatedImagePreviews.delete(oldest);
      }
      const token = randomUUID();
      this.generatedImagePreviews.set(token, { path: trustedFile, mimeType, expiresAt: now + GENERATED_IMAGE_TOKEN_TTL_MS });
      return `microlink-image://preview/${token}`;
    } catch {
      return null;
    }
  }

  async resolveGeneratedImagePreview(token: string): Promise<{ path: string; mimeType: string; size: number; mtimeMs: number } | null> {
    return this.resolveImagePreview(token);
  }

  /**
   * Preview an image that a chat message references by local path. Paths are
   * validated against every registered workspace folder; the token only carries
   * a realpath captured after that validation.
   */
  async workspaceImagePreview(requestedPath: string): Promise<string | null> {
    const trustedFile = await this.trustedWorkspaceFile(requestedPath);
    if (!trustedFile) return null;
    const mimeType = imageMimeType(trustedFile);
    if (!mimeType) return null;
    try {
      const fileStat = await stat(trustedFile);
      if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_GENERATED_IMAGE_BYTES) return null;
      this.pruneImagePreviews(this.generatedImagePreviews);
      this.pruneImagePreviews(this.workspaceImagePreviews);
      const token = randomUUID();
      this.workspaceImagePreviews.set(token, { path: trustedFile, mimeType, expiresAt: Date.now() + GENERATED_IMAGE_TOKEN_TTL_MS });
      return `microlink-image://preview/${token}`;
    } catch {
      return null;
    }
  }

  /** Open a workspace file with the operating system's default application. */
  async openWorkspacePath(requestedPath: string): Promise<void> {
    const trustedFile = await this.trustedWorkspaceFile(requestedPath);
    if (!trustedFile) throw new Error("该路径不在当前工作区内，或文件不存在。");
    const error = await shell.openPath(trustedFile);
    if (error) throw new Error(error);
  }

  private pruneImagePreviews(previews: Map<string, { path: string; mimeType: string; expiresAt: number }>): void {
    const now = Date.now();
    for (const [token, entry] of previews) {
      if (entry.expiresAt <= now) previews.delete(token);
    }
    while (previews.size >= 512) {
      const oldest = previews.keys().next().value;
      if (!oldest) break;
      previews.delete(oldest);
    }
  }

  private async trustedWorkspaceFile(requestedPath: string): Promise<string | null> {
    if (typeof requestedPath !== "string" || !requestedPath.trim()) return null;
    const roots = this.workspaceRoots();
    if (!roots.length) return null;
    const candidates = path.isAbsolute(requestedPath)
      ? [requestedPath]
      : roots.map((root) => path.resolve(root, requestedPath));
    for (const candidate of candidates) {
      try {
        const realFile = await realpath(candidate);
        for (const root of roots) {
          const realRoot = await realpath(root).catch(() => root);
          const relative = path.relative(realRoot, realFile);
          if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return realFile;
        }
      } catch { /* try the next base */ }
    }
    return null;
  }

  /** Every folder registered by any workspace, not just the active one. */
  private workspaceRoots(): string[] {
    const roots = new Set<string>(this.workspace.paths);
    try {
      const data = this.database.loadAppData();
      for (const workspace of data?.workspaces ?? []) {
        const folders = (workspace as { folders?: unknown })?.folders;
        if (!Array.isArray(folders)) continue;
        for (const folder of folders) if (typeof folder === "string" && folder) roots.add(folder);
      }
    } catch { /* an unreadable database falls back to the active workspace */ }
    return [...roots];
  }

  async resolveImagePreview(token: string): Promise<{ path: string; mimeType: string; size: number; mtimeMs: number } | null> {
    if (!/^[a-f0-9-]{36}$/i.test(token)) return null;
    const workspaceEntry = this.workspaceImagePreviews.get(token);
    if (workspaceEntry) {
      if (workspaceEntry.expiresAt <= Date.now()) {
        this.workspaceImagePreviews.delete(token);
        return null;
      }
      try {
        const realFile = await realpath(workspaceEntry.path);
        // The file must still be the same file that was validated when the token
        // was issued; a replaced symlink would resolve elsewhere.
        if (realFile !== workspaceEntry.path) return null;
        if (imageMimeType(realFile) !== workspaceEntry.mimeType) return null;
        const fileStat = await stat(realFile);
        if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_GENERATED_IMAGE_BYTES) return null;
        return { path: realFile, mimeType: workspaceEntry.mimeType, size: fileStat.size, mtimeMs: fileStat.mtimeMs };
      } catch {
        return null;
      }
    }
    const entry = this.generatedImagePreviews.get(token);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.generatedImagePreviews.delete(token);
      return null;
    }

    const generatedImagesRoot = path.join(this.codexHomePath, "generated_images");
    try {
      const [trustedRoot, trustedFile] = await Promise.all([realpath(generatedImagesRoot), realpath(entry.path)]);
      const relativePath = path.relative(trustedRoot, trustedFile);
      if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) return null;
      const extension = path.extname(trustedFile).toLowerCase();
      const allowedMimeType: Record<string, string> = {
        ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif"
      };
      if (allowedMimeType[extension] !== entry.mimeType) return null;
      const fileStat = await stat(trustedFile);
      if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_GENERATED_IMAGE_BYTES) return null;
      return { path: trustedFile, mimeType: entry.mimeType, size: fileStat.size, mtimeMs: fileStat.mtimeMs };
    } catch {
      return null;
    }
  }

  async copyGeneratedImageToClipboard(requestedPath: string): Promise<void> {
    const generatedImagesRoot = path.join(this.codexHomePath, "generated_images");
    let trustedRoot: string;
    let trustedFile: string;
    try {
      [trustedRoot, trustedFile] = await Promise.all([realpath(generatedImagesRoot), realpath(requestedPath)]);
    } catch { throw new Error("The generated image is no longer available."); }
    const relativePath = path.relative(trustedRoot, trustedFile);
    if (!relativePath || relativePath === ".." || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) throw new Error("The image path is outside the generated image folder.");
    const extension = path.extname(trustedFile).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"].includes(extension)) throw new Error("Unsupported image format.");
    const fileStat = await stat(trustedFile);
    if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > MAX_GENERATED_IMAGE_BYTES) throw new Error("The generated image is too large or invalid.");
    const png = await sharp(trustedFile, { limitInputPixels: 80_000_000, failOn: "error" }).rotate().png().toBuffer();
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) })]);
  }

  async startCommunication(): Promise<RuntimeStatus["communicationMcp"]> {
    await this.communication.start();
    return this.communication.getStatus();
  }

  async prompt(request: PromptRequest): Promise<{ accepted: true }> {
    const roomId = request.roomId;
    const agentIds = [...new Set(request.agentIds)];
    const text = typeof request.text === "string" ? request.text.trim() : "";
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId) || !text || text.length > 1_000_000 || !agentIds.length) {
      throw new Error("需要有效的会话 ID、消息内容和至少一个 Agent。");
    }
    const attachments = Array.isArray(request.attachments) ? request.attachments : [];
    if (attachments.length > MAX_PROMPT_ATTACHMENTS) throw new Error(`每条消息最多附加 ${MAX_PROMPT_ATTACHMENTS} 个文件。`);
    if (!Array.isArray(request.workspaceFolders)) throw new Error("请选择工作空间文件夹后再发送消息。");
    const userName = typeof request.userName === "string" ? request.userName.trim().replace(/[\r\n]+/g, " ").slice(0, 60) || "本机用户" : "本机用户";
    const sessionWorkspace = new WorkspaceService(request.workspaceFolders);
    await sessionWorkspace.setPaths(request.workspaceFolders);
    for (const attachment of attachments as AttachmentReference[]) {
      if (!attachment || typeof attachment.name !== "string" || attachment.name.length > 180 || typeof attachment.mimeType !== "string" ||
        typeof attachment.path !== "string" || attachment.path.length > 4096 || (attachment.kind !== "image" && attachment.kind !== "file")) {
        throw new Error("附件引用格式无效。");
      }
      await sessionWorkspace.validateFilePath(attachment.path);
    }
    const workspaceKey = sessionWorkspace.paths.join("\u0000");
    if (this.roomWorkspaceKeys.get(roomId) !== workspaceKey) {
      this.disposeRoomSessions(roomId);
      this.clearRoomRelayState(roomId);
      this.roomWorkspaceKeys.set(roomId, workspaceKey);
    }
    const agents = this.getAgents();
    const missing = agentIds.filter((id) => !isAgentId(id) || !agents.find((agent) => agent.id === id)?.configured);
    if (missing.length) {
      const hints = missing.map((id) => agents.find((agent) => agent.id === id)?.setupHint).filter(Boolean);
      throw new Error(hints[0] || "请先配置所选 Agent 的连接命令。");
    }

    const connections = await Promise.all(agentIds.map((id) => this.connectionFor(roomId, id, sessionWorkspace)));
    const busy = connections.filter((connection) => connection.status === "busy");
    if (busy.length) throw new Error(busy.map((connection) => connection.agentId).join("、") + " 正在处理上一条消息。");
    this.roomParticipants.set(roomId, new Set(this.getAgents().filter((agent) => agent.configured).map((agent) => agent.id)));
    this.roomWorkspaces.set(roomId, sessionWorkspace);
    this.roomUserNames.set(roomId, userName);
    for (const connection of connections) {
      const key = this.sessionKey(roomId, connection.agentId);
      this.relayDepths.set(key, 0);
      void connection.prompt(text, userName).catch(() => undefined).finally(() => {
        this.relayDepths.delete(key);
        void this.dispatchRelayMessages(roomId, connection.agentId);
      });
    }
    return { accepted: true };
  }

  deleteConversation(roomId: string): void {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(roomId)) throw new Error("无效的对话 ID。");
    this.disposeRoomSessions(roomId);
    this.clearRoomRelayState(roomId);
    this.roomWorkspaceKeys.delete(roomId);
  }

  cancel(roomId: string): void {
    for (const connection of this.sessions.values()) if (connection.roomId === roomId) connection.cancel();
  }

  cancelAgent(roomId: string, agentId: AgentId): void {
    const key = this.sessionKey(roomId, agentId);
    this.sessions.get(key)?.cancel();
    const queued = this.relayQueues.get(key);
    if (queued) queued.length = 0;
    this.relayQueues.delete(key);
    this.relayDepths.delete(key);
  }

  answerPermission(approvalId: string, optionId: string): void {
    this.permissions.answer(approvalId, optionId);
  }

  dispose(): void {
    this.generatedImagePreviews.clear();
    this.workspaceImagePreviews.clear();
    for (const harnessId of [...this.deepSeekLogins.keys()]) this.stopDeepSeekLogin(harnessId);
    for (const harnessId of [...this.codexLogins.keys()]) this.stopCodexLogin(harnessId);
    this.attachmentUploads.clear();
    this.reservedAttachmentUploadBytes = 0;
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
    this.communication.dispose();
    this.roomParticipants.clear();
    this.roomWorkspaces.clear();
    this.roomUserNames.clear();
    this.relayQueues.clear();
    this.relayWorkers.clear();
    this.relayDepths.clear();
    this.permissions.cancelAll();
    this.database.close();
  }

  private async connectionFor(roomId: string, agentId: AgentId, workspace: WorkspaceService): Promise<AcpConnection> {
    const key = roomId + "\u0000" + agentId;
    const old = this.sessions.get(key);
    if (old?.status === "online" || old?.status === "busy") return old;
    if (old?.status === "connecting") {
      await old.start();
      return old;
    }
    old?.dispose();

    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agent.configured) throw new Error(agent?.setupHint || "Agent 尚未配置。");
    const { launch, environment } = this.launchFor(agent, { roomId, workspace });
    const connection = new AcpConnection(
      agent,
      roomId,
      launch,
      workspace,
      this.permissions,
      this.communication,
      this.emit,
      environment
    );
    this.sessions.set(key, connection);
    try {
      await connection.start();
      return connection;
    } catch (error) {
      this.sessions.delete(key);
      throw error;
    }
  }

  private releaseAttachmentUpload(uploadId: string): void {
    const upload = this.attachmentUploads.get(uploadId);
    if (!upload) return;
    this.attachmentUploads.delete(uploadId);
    this.reservedAttachmentUploadBytes = Math.max(0, this.reservedAttachmentUploadBytes - upload.byteSize);
  }

  private expireAttachmentUploads(): void {
    const now = Date.now();
    for (const [uploadId, upload] of this.attachmentUploads) {
      if (upload.expiresAt <= now) this.releaseAttachmentUpload(uploadId);
    }
  }

  /**
   * Environment for an Agent process: the Harness configuration supplies base
   * values and PATH entries, then a capability profile may add the vendor
   * variables that Harness needs to honor MicroLink's per-agent settings.
   */
  private agentEnvironment(agent: AgentDefinition): NodeJS.ProcessEnv {
    return this.harnessEnvironment(this.harnesses.get(agent.harnessId), agent);
  }

  /**
   * The same environment for any Harness configuration, including an unsaved
   * draft. A connectivity test passes no Agent, so it runs with the defaults a
   * new Agent would get.
   */
  private harnessEnvironment(harness: HarnessConfiguration | undefined, agent?: Partial<Pick<AgentDefinition, "model" | "reasoningEffort" | "capabilities" | "permission">>): NodeJS.ProcessEnv {
    const profile = capabilityProfileOf(harness?.capabilityProfile);
    const environment = buildLaunchEnvironment(
      process.env,
      harness ?? {
        id: "",
        name: "",
        description: "",
        command: "",
        args: [],
        cwd: "",
        env: {},
        capabilityProfile: profile,
        builtIn: false
      },
      [path.join(this.appRoot, "node_modules", ".bin"), ...(this.runtime ? [path.dirname(this.runtime.path)] : [])]
    );
    if (profile === "codex") {
      environment.CODEX_HOME = environment.CODEX_HOME || this.codexHomePath;
      environment.TEMP = environment.TEMP || this.codexTempPath;
      environment.TMP = environment.TMP || this.codexTempPath;
      environment.TMPDIR = environment.TMPDIR || this.codexTempPath;
    }
    if (profile === "deepseek") {
      // Mirrors CODEX_HOME: dsh must own its profiles, sessions and storages, so
      // it never writes into the user's shared ~/.dsh while running under MicroLink.
      const configured = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
      environment.DSH_HOME = configured || this.defaultDshHomePath;
      // dsh's own permission preset: read-only / workspace-write / danger-full-access.
      environment.DSH_PERMISSION_MODE = agent?.permission?.mode ?? "workspace-write";
    }
    const model = (agent?.model ?? "").trim();
    const reasoningEffort = agent?.reasoningEffort ?? "";
    if (profile === "codex" && (model || reasoningEffort || agent?.capabilities?.mode === "custom")) {
      let codexConfig: Record<string, unknown> = {};
      if (environment.CODEX_CONFIG) {
        try {
          const parsed = JSON.parse(environment.CODEX_CONFIG);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("CODEX_CONFIG 须为 JSON 对象。");
          codexConfig = parsed as Record<string, unknown>;
        } catch {
          throw new Error("Codex 的 CODEX_CONFIG 不是有效 JSON，无法合并模型设置。");
        }
      }
      const capabilities = agent?.capabilities;
      const skills = codexConfig.skills && typeof codexConfig.skills === "object" ? codexConfig.skills as Record<string, any> : {};
      const bundled = skills.bundled && typeof skills.bundled === "object" ? skills.bundled as Record<string, unknown> : {};
      const plugins = codexConfig.plugins && typeof codexConfig.plugins === "object" ? codexConfig.plugins as Record<string, any> : {};
      const defaultPlugin = plugins._default && typeof plugins._default === "object" ? plugins._default as Record<string, unknown> : {};
      const pluginsEnabled = capabilities?.plugins.includes("installed") ?? true;
      const configuredPlugins = Object.fromEntries(Object.entries(plugins).map(([pluginId, settings]) => [
        pluginId,
        pluginId === "_default" || !settings || typeof settings !== "object"
          ? settings
          : { ...(settings as Record<string, unknown>), enabled: pluginsEnabled }
      ]));
      environment.CODEX_CONFIG = JSON.stringify({
        ...codexConfig,
        ...(model ? { model } : {}),
        ...(reasoningEffort ? { model_reasoning_effort: reasoningEffort } : {}),
        ...(capabilities?.mode === "custom" ? {
          skills: {
            ...skills,
            bundled: { ...bundled, enabled: capabilities.skills.includes("bundled") }
          },
          plugins: { ...configuredPlugins, _default: { ...defaultPlugin, enabled: pluginsEnabled } }
        } : {})
      });
    }
    if (profile === "deepseek") {
      const capabilities = agent?.capabilities;
      const dshMcpResourceTools = ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];
      const selectedDshMcpTools = capabilities?.mcpServers.includes("microlink_agent_communication") && capabilities.mcpServers.includes("deepseek_mcp_resources")
        ? capabilities.mcpTools.deepseek_mcp_resources ?? []
        : [];
      environment.MICROLINK_AGENT_CAPABILITY_POLICY = capabilities?.mode === "custom"
        ? JSON.stringify({
          mode: "custom",
          tools: [...capabilities.tools, ...selectedDshMcpTools.filter((tool) => dshMcpResourceTools.includes(tool))],
          mcpTools: [
            ...(capabilities.mcpServers.includes("microlink_agent_communication")
              ? (capabilities.mcpTools.microlink_agent_communication ?? []).map((tool) => `mcp__microlink_agent_communication__${tool}`)
              : []),
            ...selectedDshMcpTools.filter((tool) => dshMcpResourceTools.includes(tool))
          ]
        })
        : "";
    }
    if (profile === "codex" && !environment.CODEX_PATH) {
      // Codex is resolved from PATH (the adapter normally ships its own copy).
      // MicroLink no longer points the adapter at a bundled binary.
      const names = process.platform === "win32" ? ["codex.exe", "codex.cmd", "codex.bat"] : ["codex"];
      for (const directory of (environment.PATH ?? "").split(path.delimiter)) {
        const match = names.map((name) => path.join(directory, name)).find((candidate) => existsSync(candidate));
        if (match) {
          environment.CODEX_PATH = match;
          break;
        }
      }
      if (!environment.CODEX_PATH && process.platform === "win32") {
        const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
        const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const query = "$app = Get-AppxPackage -Name 'OpenAI.Codex*' | Sort-Object Version -Descending | Select-Object -First 1; if ($app) { Join-Path $app.InstallLocation 'app\\resources\\codex.exe' }";
        const result = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], { encoding: "utf8", timeout: 10000, windowsHide: true });
        const executable = result.stdout?.trim();
        if (result.status === 0 && executable && existsSync(executable)) environment.CODEX_PATH = executable;
      }
    }
    return environment;
  }

  private disposeAgentSessions(agentId: AgentId): void {
    for (const [key, session] of this.sessions) {
      if (session.agentId !== agentId) continue;
      session.dispose();
      this.sessions.delete(key);
    }
    this.permissions.cancelAgent(agentId);
  }

  private disposeRoomSessions(roomId: string): void {
    for (const [key, session] of this.sessions) {
      if (session.roomId !== roomId) continue;
      session.dispose();
      this.sessions.delete(key);
    }
    this.permissions.cancelRoom(roomId);
  }

  private async saveSettings(): Promise<void> {
    this.database.saveAgentSettings({
      version: SETTINGS_VERSION,
      workspace: this.workspace.path,
      harnesses: this.getHarnesses(),
      agents: [...this.agentSettings.values()]
    }, this.workspace.path);
  }

  private async writeDeepSeekModelPatches(): Promise<void> {
    const agentIds = [...this.agentSettings.values()]
      .filter((agent) => {
        const harness = this.harnesses.get(agent.harnessId);
        return capabilityProfileOf(harness?.capabilityProfile) === "deepseek" && Boolean(harness?.args.includes("--profile"));
      })
      .map((agent) => agent.id);
    if (!agentIds.length) return;
    let template: string;
    try {
      template = await readFile(this.deepseekPatchTemplatePath, "utf8");
    } catch {
      // Without the bundled template the Harness owns its own profile config, and
      // MicroLink must not invent a patch file it cannot validate.
      return;
    }
    if (!/^\s+model:\s*.+$/m.test(template)) return;
    for (const id of agentIds) {
      const agent = this.agentSettings.get(id);
      if (!agent) continue;
      const requestedModel = agent.model.trim();
      let patch = requestedModel
        ? template.replace(/^(\s+model:\s*).+$/m, (_line, prefix: string) => `${prefix}${JSON.stringify(requestedModel)}`)
        : template;
      const capabilities = agent?.capabilities;
      if (capabilities?.mode === "custom") {
        patch += `\n- insert:\n    - id: microlink-agent-capability-policy\n      name: ${JSON.stringify(this.deepseekCapabilityPolicyPath)}\n`;
        if (!capabilities.skills.includes("skills")) {
          patch += "- id: skill\n  disabled: true\n- id: skill-filesystem\n  disabled: true\n- id: tool-skill\n  disabled: true\n- id: upstream-skills\n  disabled: true\n";
        }
      }
      await writeFile(this.modelPatchPath(id), patch, "utf8");
    }
  }

  private listCommunicationAgents(roomId: string, sourceAgentId: AgentId): CommunicationAgent[] {
    const participants = this.roomParticipants.get(roomId);
    if (!participants) return [];
    return [...participants]
      .filter((agentId) => agentId !== sourceAgentId)
      .map((agentId) => {
        const connection = this.sessions.get(this.sessionKey(roomId, agentId));
        return {
          id: agentId,
          name: this.agentSettings.get(agentId)?.name ?? agentId,
          status: connection?.status ?? "offline"
        };
      });
  }

  private async queueAgentMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): Promise<{ messageId: string }> {
    const participants = this.roomParticipants.get(roomId);
    if (sourceAgentId === targetAgentId) throw new Error("Agent 不能给自己发送协作消息。");
    if (!participants?.has(sourceAgentId) || !participants.has(targetAgentId)) {
      throw new Error("消息只能发送给当前MicroLink会话中已配置的其他 Agent。");
    }
    const targetKey = this.sessionKey(roomId, targetAgentId);
    if (!this.roomWorkspaces.has(roomId)) throw new Error("当前MicroLink会话没有可用的工作空间上下文。");
    const sourceDepth = this.relayDepths.get(this.sessionKey(roomId, sourceAgentId)) ?? 0;
    if (sourceDepth >= MAX_RELAY_DEPTH) throw new Error(`协作转发最多 ${MAX_RELAY_DEPTH} 跳，避免 Agent 之间无限循环。`);
    const queue = this.relayQueues.get(targetKey) ?? [];
    if (queue.length >= MAX_QUEUED_MESSAGES_PER_AGENT) throw new Error("目标 Agent 的待处理协作消息已满，请稍后重试。");

    const relay: RelayMessage = {
      id: randomUUID(),
      sourceAgentId,
      message: message.trim(),
      depth: sourceDepth + 1
    };
    queue.push(relay);
    this.relayQueues.set(targetKey, queue);
    void this.dispatchRelayMessages(roomId, targetAgentId);
    return { messageId: relay.id };
  }

  private async dispatchRelayMessages(roomId: string, targetAgentId: AgentId): Promise<void> {
    const key = this.sessionKey(roomId, targetAgentId);
    if (this.relayWorkers.has(key)) return;
    this.relayWorkers.add(key);
    try {
      const queue = this.relayQueues.get(key);
      if (!queue?.length) return;
      let connection = this.sessions.get(key);
      if (!connection || connection.status === "offline" || connection.status === "error") {
        const workspace = this.roomWorkspaces.get(roomId);
        if (!workspace) return;
        try {
          connection = await this.connectionFor(roomId, targetAgentId, workspace);
        } catch {
          return;
        }
        if (this.relayQueues.get(key) !== queue) return;
      }
      if (connection.status === "busy") return;

      while (queue.length) {
        const relay = queue.shift()!;
        this.relayDepths.set(key, relay.depth);
        const sourceName = this.agentSettings.get(relay.sourceAgentId)?.name ?? relay.sourceAgentId;
        const relayPrompt = [
          `你收到一条来自MicroLink会话中 ${sourceName} 的协作消息（消息 ID：${relay.id}）。`,
          "请直接处理或回答下面的内容。你的回复会显示在双方共享的聊天记录中。",
          "如需再请另一位参与 Agent 协助，可以使用 send_message；避免重复转发或形成循环。",
          "",
          relay.message
        ].join("\n");
        try {
          await connection.prompt(relayPrompt, this.roomUserNames.get(roomId));
        } catch {
          // AcpConnection emits the failure into the shared conversation.
        } finally {
          if (this.relayDepths.get(key) === relay.depth) this.relayDepths.delete(key);
        }
      }
    } finally {
      this.relayWorkers.delete(key);
      if (!this.relayQueues.get(key)?.length) this.relayQueues.delete(key);
    }
  }

  private clearRoomRelayState(roomId: string): void {
    this.roomParticipants.delete(roomId);
    this.roomWorkspaces.delete(roomId);
    this.roomUserNames.delete(roomId);
    for (const key of this.relayQueues.keys()) {
      if (key.startsWith(roomId + "\u0000")) this.relayQueues.delete(key);
    }
    for (const key of this.relayDepths.keys()) {
      if (key.startsWith(roomId + "\u0000")) this.relayDepths.delete(key);
    }
  }

  private sessionKey(roomId: string, agentId: AgentId): string {
    return roomId + "\u0000" + agentId;
  }
}
