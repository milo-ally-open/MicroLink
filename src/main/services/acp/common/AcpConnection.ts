import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { CoreEvent } from "../../../../shared/contracts/events";
import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentModelOption } from "../../../../shared/contracts/agent";
import type { AppLanguage } from "../../../../shared/contracts/application";
import type { WorkspaceFolderAssociation } from "../../../../shared/contracts/workspace";
import { declareSessionScope, type DeclaredSessionScope } from "../../../../shared/agentScope";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../../shared/agentPromptI18n";
import type { PermissionRequestPort } from "../../../../core/application/ports/PermissionRequestPort";
import { WorkspaceService } from "../../workspace/WorkspaceService";
import type { LaunchCommand } from "../../../utils/launchCommand";
import { terminateProcessTree } from "../../../utils/terminateProcessTree";
import type { AgentToolServerPort, AgentToolServerRegistration } from "../../../../core/application/ports/AgentToolServerPort";
import { DEFAULT_WORKSPACE_MCP_TOOLS, WORKSPACE_MCP_TOOL_GROUPS } from "../../../../shared/workspaceMcpTools";
import { ACP_CLIENT_CAPABILITIES, ACP_PROTOCOL_LABEL, ACP_PROTOCOL_VERSION, readAcpCapabilities, supportsAcpProtocolVersion } from "../../../../shared/acpProtocol";
import { resolveAgentPrompt } from "./agentPrompts";
import { mapAcpNotification } from "./AcpEventMapper";

const CLIENT_INFO = { name: "microlink", title: "MicroLink", version: "0.2.0" };

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: Record<string, any>;
  result?: Record<string, any>;
  error?: { message?: string };
}

interface PendingRequest {
  resolve: (value: Record<string, any>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

function parseModelSelection(value: string, providerFallback?: string | null): { modelId: string; providerId: string | null } {
  try {
    const decoded: unknown = JSON.parse(value);
    if (Array.isArray(decoded) && typeof decoded[0] === "string" && typeof decoded[1] === "string") {
      return { providerId: decoded[0], modelId: decoded[1] };
    }
  } catch { /* most ACP servers use the model ID itself as the selector value */ }
  return { providerId: providerFallback || null, modelId: value };
}

function isTransientStartupError(error: Error): boolean {
  return /\b(?:EPERM|EACCES|EBUSY)\b|operation not permitted|resource busy|being used by another process|拒绝访问|另一个程序正在使用/i.test(error.message);
}

export class AcpConnection {
  readonly roomId: string;
  readonly agentId: AgentId;
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private sequence = 0;
  private pending = new Map<number, PendingRequest>();
  private sessionId: string | null = null;
  private starting: Promise<void> | null = null;
  private busy = false;
  private closed = false;
  private intentionalClose = false;
  private communicationRegistration: AgentToolServerRegistration | null = null;
  private baseMcpTools: readonly string[] = [];
  private planSkillActive = false;
  private authMethods: Array<Record<string, any>> = [];
  private agentCapabilities: Record<string, any> = {};
  private declaredScope: DeclaredSessionScope = { cwd: "", additionalDirectories: [], undeclaredDirectories: [] };
  private modelCatalog: AgentModelCatalog;
  /** Directories the user allowed for the rest of this room/agent session. */
  private readonly sessionWriteGrants = new Set<string>();

  private suppressFailureEvents = false;
  private suppressedFailure: Error | null = null;
  private retriedTransientFailure = false;

  constructor(
    private readonly agent: AgentConfiguration,
    roomId: string,
    private readonly launch: LaunchCommand,
    private readonly workspace: WorkspaceService,
    private readonly permissions: PermissionRequestPort,
    private readonly communication: AgentToolServerPort,
    private readonly emit: (event: CoreEvent) => void,
    private readonly environment: NodeJS.ProcessEnv,
    private readonly openExternal: (url: string) => Promise<void>,
    private readonly workspaceId = "default-workspace",
    readonly language: AppLanguage = "en",
    private readonly workspaceAssociations: readonly WorkspaceFolderAssociation[] = []
  ) {
    this.roomId = roomId;
    this.agentId = agent.id;
    this.modelCatalog = { optionId: null, currentValue: agent.model, options: [], advertised: false, reasoningOption: null };
  }

  getModelCatalog(): AgentModelCatalog {
    return {
      ...this.modelCatalog,
      options: this.modelCatalog.options.map((option) => ({ ...option })),
      reasoningOption: this.modelCatalog.reasoningOption ? {
        ...this.modelCatalog.reasoningOption,
        options: this.modelCatalog.reasoningOption.options.map((option) => ({ ...option }))
      } : null
    };
  }

  /** What the server advertised in `initialize`; empty before the first start. */
  getCapabilities(): AgentCapabilitiesReport {
    return readAcpCapabilities(this.agentCapabilities);
  }

  /**
   * Describes the workspace to the Agent without over-claiming: only the `cwd`
   * and any `additionalDirectories` were actually declared to the server. Other
   * folders may still be reachable by absolute path, but that is the Harness's
   * decision, not a grant from MicroLink.
   */
  private workspaceScopeDescription(): string {
    const prompts = getAgentPromptMessages(this.language).workspaceScope;
    const lines: string[] = [];
    if (!this.declaredScope.cwd && !this.declaredScope.additionalDirectories.length && !this.declaredScope.undeclaredDirectories.length) {
      lines.push(prompts.noLocalFolders);
    }
    if (this.declaredScope.cwd) lines.push(formatAgentPrompt(prompts.cwd, { path: this.declaredScope.cwd }));
    if (this.declaredScope.additionalDirectories.length) {
      lines.push(prompts.additional);
      lines.push(...this.declaredScope.additionalDirectories.map((folder) => `- ${folder}`));
    }
    if (this.declaredScope.undeclaredDirectories.length) {
      lines.push(prompts.undeclared);
      lines.push(...this.declaredScope.undeclaredDirectories.map((folder) => `- ${folder}`));
    }
    const remoteFolders = this.workspaceAssociations.filter((folder) => folder.kind === "remote");
    if (remoteFolders.length) {
      lines.push(prompts.remoteFolders);
      lines.push(...remoteFolders.map((folder) => formatAgentPrompt(prompts.remoteFolder, {
        connection_id: JSON.stringify(folder.connectionId),
        path: JSON.stringify(folder.path)
      })));
      lines.push(prompts.remoteInstruction);
    }
    return lines.join("\n");
  }

  get status(): "offline" | "connecting" | "online" | "busy" | "error" {
    if (this.busy) return "busy";
    if (this.sessionId && !this.closed) return "online";
    if (this.starting && !this.closed) return "connecting";
    return this.closed ? "error" : "offline";
  }

  async start(initialMcpGroupIds: readonly string[] = []): Promise<void> {
    if (this.sessionId && !this.closed) return;
    if (this.starting) return this.starting;
    this.starting = this.openWithRetry(initialMcpGroupIds).finally(() => { this.starting = null; });
    return this.starting;
  }

  /**
   * A Harness may keep its own state files (for example a profile config) in the
   * user's home directory. Another process holding or scanning one of those files
   * makes the first launch fail with EPERM/EACCES/EBUSY even though the Harness
   * itself is correctly configured, so one delayed retry is attempted before the
   * failure is reported to the user.
   */
  private async openWithRetry(initialMcpGroupIds: readonly string[]): Promise<void> {
    this.suppressFailureEvents = true;
    this.suppressedFailure = null;
    try {
      await this.openSession(true, initialMcpGroupIds);
      this.suppressFailureEvents = false;
      this.retriedTransientFailure = false;
      this.suppressedFailure = null;
      return;
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error));
      this.suppressFailureEvents = false;
      const retry = !this.retriedTransientFailure && isTransientStartupError(failure);
      if (!retry) {
        // The first attempt was silent so a retry could run unnoticed; report it
        // now that no retry will happen.
        const suppressed = this.suppressedFailure;
        this.suppressedFailure = null;
        if (suppressed) this.reportFailure(suppressed);
        throw failure;
      }
      this.suppressedFailure = null;
      this.retriedTransientFailure = true;
      this.resetFailedAttempt();
      this.emitStatus("connecting", "Agent 服务启动时文件被占用，正在重试…");
      await new Promise((resolve) => setTimeout(resolve, 500));
      await this.openSession(true, initialMcpGroupIds);
    }
  }

  private resetFailedAttempt(): void {
    this.intentionalClose = true;
    if (this.child) terminateProcessTree(this.child);
    this.child = null;
    this.sessionId = null;
    this.busy = false;
    this.closed = false;
    this.buffer = "";
    for (const pending of this.pending.values()) clearTimeout(pending.timer);
    this.pending.clear();
    this.intentionalClose = false;
  }

  async authenticate(methodId: string): Promise<void> {
    if (this.sessionId && !this.closed) throw new Error("请在 Agent 会话启动前完成登录。");
    if (!this.starting && (!this.child || this.closed)) {
      this.starting = this.openSession(false).finally(() => { this.starting = null; });
    }
    if (this.starting) await this.starting;
    if (!this.authMethods.some((method) => method?.id === methodId || method?.methodId === methodId)) {
      throw new Error("服务没有提供所需的登录方式：" + methodId);
    }
    await this.request("authenticate", { methodId }, 10 * 60 * 1000);
  }

  private async openSession(createSession = true, initialMcpGroupIds: readonly string[] = []): Promise<void> {
    this.closed = false;
    this.intentionalClose = false;
    this.emitStatus("connecting");
    const child = spawn(this.launch.command, this.launch.args, {
      cwd: this.launch.cwd || this.workspace.path,
      env: { ...this.environment, ...this.launch.env },
      windowsHide: true,
      windowsVerbatimArguments: this.launch.windowsVerbatimArguments,
      shell: false,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"]
    });
    this.child = child;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { if (this.child === child) this.onStdout(chunk); });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
    // Late events from a replaced child must not tear down the new attempt.
    child.once("error", (error) => { if (this.child === child) this.fail(error); });
    child.once("close", (code, signal) => {
      if (this.child !== child || this.intentionalClose) return;
      const detail = "Agent 进程已退出" +
        (code === null ? "" : "（退出码 " + code + "）") +
        (signal ? "（" + signal + "）" : "") +
        (stderr.trim() ? "：" + stderr.trim() : "");
      this.fail(new Error(detail));
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("启动 Agent 超时。")), 15000);
      child.once("spawn", () => { clearTimeout(timer); resolve(); });
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
    });

    try {
      const initialized = await this.request("initialize", {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientInfo: CLIENT_INFO,
        clientCapabilities: ACP_CLIENT_CAPABILITIES
      }, 60000);
      if (!supportsAcpProtocolVersion(initialized.protocolVersion)) {
        throw new Error("Agent 选择了协议版本 " + initialized.protocolVersion + "；当前客户端实现 " + ACP_PROTOCOL_LABEL + "。");
      }
      this.authMethods = Array.isArray(initialized.authMethods) ? initialized.authMethods : [];
      this.agentCapabilities = initialized.agentCapabilities && typeof initialized.agentCapabilities === "object"
        ? initialized.agentCapabilities as Record<string, any>
        : {};

      if (!createSession) return;

      const capabilities = this.agent.capabilities;
      const presetMode = !capabilities || capabilities.mode === "preset";
      const communicationEnabled = presetMode || capabilities.mcpServers.includes("microlink_workspace");
      if (communicationEnabled) {
        this.baseMcpTools = presetMode
          ? DEFAULT_WORKSPACE_MCP_TOOLS
          : capabilities?.mcpTools.microlink_workspace ?? [];
      }
      const enabledTools = this.toolsForSkillGroups(initialMcpGroupIds, communicationEnabled);
      // The always-available MicroLink Search MCP is hosted alongside the
      // workspace tools and provides discovery when a Harness caches tools/list.
      // Workspace operations remain filtered by the selected Skill group.
      this.communicationRegistration = await this.communication.registerAgent(this.roomId, this.workspaceId, this.agentId, enabledTools, this.language);
      const session = this.agentCapabilities?.sessionCapabilities ?? {};
      this.declaredScope = declareSessionScope(this.workspace.paths, Boolean(session.additionalDirectories));
      const created = await this.request("session/new", {
        cwd: this.declaredScope.cwd || this.launch.cwd || this.workspace.path,
        ...(this.declaredScope.additionalDirectories.length
          ? { additionalDirectories: this.declaredScope.additionalDirectories }
          : {}),
        mcpServers: this.communicationRegistration?.mcpServers ?? []
      }, 60000);
      if (typeof created.sessionId !== "string" || !created.sessionId) throw new Error("Agent 未返回 sessionId。");
      this.sessionId = created.sessionId;
      this.updateModelCatalog(created.configOptions);
      await this.applyInitialConfiguration();
      this.emitStatus("online", "Agent 服务已连接");
    } catch (error) {
      this.releaseCommunicationRegistration();
      this.fail(error instanceof Error ? error : new Error(String(error)));
      if (this.child) terminateProcessTree(this.child);
      throw error;
    }
  }

  private write(message: Record<string, unknown>): void {
    if (!this.child || this.closed || !this.child.stdin.writable) throw new Error("Agent 连接已关闭。");
    this.child.stdin.write(JSON.stringify(message) + "\n");
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs = 120000): Promise<Record<string, any>> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("请求超时：" + method));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.write({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private respond(id: string | number, result: Record<string, unknown>): void {
    this.write({ jsonrpc: "2.0", id, result });
  }

  private respondError(id: string | number, code: number, message: string): void {
    this.write({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      try {
        this.onMessage(JSON.parse(line) as JsonRpcMessage);
      } catch {
        this.emit({ type: "agent_error", roomId: this.roomId, agentId: this.agentId, message: "Agent 输出中出现了无效 JSON-RPC 消息。" });
      }
    }
  }

  /**
   * Per-Agent policy for MicroLink's own file bridge. Harness tools are not
   * affected: their filesystem policy stays with the Harness.
   */
  private clientWriteDenial(target: string): string {
    const permission = this.agent.permission;
    if (!permission) return "";
    const mode = permission.mode ?? "workspace-write";
    if (mode === "read-only") return "该 Agent 处于「仅可查看」模式，MicroLink 不会代理文件写入。";
    if (mode === "danger-full-access") return "";
    const resolved = path.resolve(target);
    for (const folder of permission.readOnlyFolders) {
      const relative = path.relative(path.resolve(folder), resolved);
      if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) {
        return `该目录被 Agent 权限标记为只读：${this.workspace.displayPath(folder)}`;
      }
    }
    return "";
  }

  /** A session grant covers the granted directory and its descendants. */
  private hasSessionWriteGrant(target: string): boolean {
    if (!this.sessionWriteGrants.size) return false;
    const resolved = path.resolve(target);
    for (const root of this.sessionWriteGrants) {
      const relative = path.relative(root, resolved);
      if (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))) return true;
    }
    return false;
  }

  private onMessage(message: JsonRpcMessage): void {
    const notification = mapAcpNotification(message, { roomId: this.roomId, agentId: this.agentId });
    if (notification) {
      const update = notification.update;
      if (update.kind === "config_options") this.updateModelCatalog(update.configOptions);
      this.emit(notification);
      return;
    }

    if (message.method && message.id !== undefined) {
      this.handleClientRequest(message).catch((error: unknown) => {
        try { this.respondError(message.id!, -32000, error instanceof Error ? error.message : String(error)); } catch { /* connection may have closed */ }
        this.emit({ type: "agent_error", roomId: this.roomId, agentId: this.agentId, message: error instanceof Error ? error.message : String(error) });
      });
      return;
    }

    // JSON-RPC request IDs are scoped to the sender. An agent's server request
    // (for example elicitation/create while authenticate is pending) can reuse
    // an ID that the client has in its pending map. Route methods first so the
    // server request is answered instead of being mistaken for our response.
    if (message.id !== undefined && typeof message.id === "number" && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id)!;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message || "Agent 请求失败。"));
      else pending.resolve(message.result || {});
    }
  }

  private async handleClientRequest(message: JsonRpcMessage): Promise<void> {
    const params = message.params || {};
    if (message.method === "elicitation/create") {
      if (params.mode !== "url" || typeof params.url !== "string" || typeof params.message !== "string") {
        this.respond(message.id!, { action: "decline" });
        return;
      }
      let url: URL;
      try { url = new URL(params.url); } catch {
        this.respond(message.id!, { action: "decline" });
        return;
      }
      if (url.protocol !== "https:") {
        this.respond(message.id!, { action: "decline" });
        return;
      }
      this.emit({
        type: "auth_url",
        roomId: this.roomId,
        agentId: this.agentId,
        url: url.toString(),
        message: params.message
      });
      this.respond(message.id!, { action: "accept" });
      void this.openExternal(url.toString()).catch((error: unknown) => {
        this.emit({
          type: "auth_url",
          roomId: this.roomId,
          agentId: this.agentId,
          url: url.toString(),
          message: params.message,
          browserError: error instanceof Error ? error.message : String(error)
        });
      });
      return;
    }

    if (message.method === "fs/read_text_file") {
      if (params.sessionId !== this.sessionId) throw new Error("未知 Agent 会话。");
      if (this.planSkillActive) {
        this.respondError(message.id!, -32000, "MicroLink Plan 模式禁止使用 Harness 原生文件读取工具。请只使用当前已启用的 MicroLink Plan MCP 工具。");
        return;
      }
      const content = await this.workspace.readTextFile(String(params.path ?? ""), params.line, params.limit);
      this.respond(message.id!, { content });
      return;
    }

    if (message.method === "fs/write_text_file") {
      if (params.sessionId !== this.sessionId) throw new Error("未知 Agent 会话。");
      if (this.planSkillActive) {
        this.respondError(message.id!, -32000, "MicroLink Plan 模式禁止使用 Harness 原生文件写入工具。请只使用当前已启用的 MicroLink Plan MCP 工具。");
        return;
      }
      if (typeof params.content !== "string") throw new Error("写入内容必须是文本。");
      const target = String(params.path ?? "");
      const denial = this.clientWriteDenial(target);
      if (denial) {
        this.emit({
          type: "permission_result",
          roomId: this.roomId,
          agentId: this.agentId,
          approvalId: "policy-" + randomUUID(),
          source: "client-fs",
          scope: "once",
          decision: "deny",
          title: denial,
          target: this.workspace.displayPath(target),
          at: Date.now()
        });
        this.respondError(message.id!, -32000, denial);
        return;
      }
      if (this.hasSessionWriteGrant(target)) {
        await this.workspace.writeTextFile(target, params.content);
        this.respond(message.id!, {});
        this.emit({ type: "file_written", roomId: this.roomId, agentId: this.agentId, path: this.workspace.displayPath(target) });
        return;
      }
      const optionId = await this.permissions.request({
        roomId: this.roomId,
        agentId: this.agentId,
        title: "允许 Agent 写入文件？",
        description: this.workspace.displayPath(target),
        source: "client-fs",
        scope: "once",
        options: [
          { optionId: "allow-once", name: "允许这一次", kind: "allow_once" },
          { optionId: "allow-session", name: "本会话允许", kind: "allow_session" },
          { optionId: "reject-once", name: "拒绝", kind: "reject_once" }
        ]
      });
      if (optionId === "allow-once" || optionId === "allow-session") {
        if (optionId === "allow-session") {
          this.sessionWriteGrants.add(path.dirname(path.resolve(target)));
          this.emitStatus("online", `已允许本会话写入 ${this.workspace.displayPath(path.dirname(target))}`);
        }
        await this.workspace.writeTextFile(target, params.content);
        this.respond(message.id!, {});
        this.emit({ type: "file_written", roomId: this.roomId, agentId: this.agentId, path: this.workspace.displayPath(target) });
      } else {
        this.respondError(message.id!, -32000, "用户拒绝了文件写入。");
      }
      return;
    }

    if (message.method === "session/request_permission") {
      if (params.sessionId !== this.sessionId) throw new Error("未知 Agent 会话。");
      if (this.planSkillActive) {
        this.respond(message.id!, { outcome: { outcome: "cancelled" } });
        return;
      }
      const options = Array.isArray(params.options) ? params.options : [];
      const optionId = await this.permissions.request({
        roomId: this.roomId,
        agentId: this.agentId,
        title: String(params.toolCall?.title ?? "Agent 请求执行操作"),
        description: String(params.toolCall?.name ?? "请查看 Agent 的权限请求"),
        source: "harness-tool",
        scope: "once",
        toolCall: params.toolCall || {},
        options
      });
      this.respond(message.id!, optionId === "cancelled"
        ? { outcome: { outcome: "cancelled" } }
        : { outcome: { outcome: "selected", optionId } });
      return;
    }

    this.respondError(message.id!, -32601, "MicroLink客户端未实现 " + message.method + "。");
  }

  async prompt(text: string, userName = "本机用户"): Promise<void> {
    if (!this.sessionId) await this.start();
    if (this.busy) throw new Error(this.agent.name + " 正在处理上一条消息。");
    this.busy = true;
    this.emitStatus("busy");
    try {
      const workspaceContext = this.workspaceScopeDescription();
      const instructions = resolveAgentPrompt(this.agent.instructions, {
        agent_name: this.agent.name,
        agent_role: this.agent.role,
        agent_description: this.agent.description,
        workspace_folders: workspaceContext,
        user_name: userName
      }, this.language);
      const prompt = [instructions, text].filter(Boolean).join("\n\n");
      await this.request("session/prompt", {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text: prompt }]
      }, 10 * 60 * 1000);
      this.emitStatus("online");
      this.emit({ type: "turn_complete", roomId: this.roomId, agentId: this.agentId });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.emitStatus("error", detail);
      this.emit({ type: "agent_error", roomId: this.roomId, agentId: this.agentId, message: detail });
      throw error;
    } finally {
      this.busy = false;
    }
  }

  async configureSkillMcpGroups(groupIds: readonly string[]): Promise<void> {
    const enabledTools = this.toolsForSkillGroups(groupIds, Boolean(this.communicationRegistration));
    await this.communicationRegistration?.updateTools?.(enabledTools);
  }

  private toolsForSkillGroups(groupIds: readonly string[], communicationEnabled: boolean): string[] {
    const selected = new Set(groupIds);
    const groupTools = WORKSPACE_MCP_TOOL_GROUPS.filter(({ id }) => selected.has(id)).flatMap(({ toolIds }) => toolIds);
    const allowed = new Set(this.baseMcpTools);
    const enabledTools = [...new Set(groupTools)].filter((toolId) => allowed.has(toolId));
    this.planSkillActive = selected.has("microlink-plan");
    if (groupIds.length && !communicationEnabled) {
      throw new Error("Enable MicroLink Workspace MCP for this Agent before selecting a MicroLink MCP Skill.");
    }
    if (groupIds.some((id) => WORKSPACE_MCP_TOOL_GROUPS.some((group) => group.id === id)) && !enabledTools.length) {
      throw new Error("This Agent's MicroLink MCP configuration does not allow tools from the selected Skill.");
    }
    return enabledTools;
  }

  cancel(): void {
    if (this.sessionId && this.busy) this.write({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: this.sessionId } });
  }

  async close(): Promise<void> {
    const sessionId = this.sessionId;
    if (sessionId && !this.closed) {
      this.intentionalClose = true;
      try { await this.request("session/close", { sessionId }, 5000); } catch { /* best effort */ }
    }
    this.dispose();
  }

  dispose(): void {
    this.intentionalClose = true;
    this.closed = true;
    this.releaseCommunicationRegistration();
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Agent 连接已关闭。"));
    }
    this.pending.clear();
    if (this.child) terminateProcessTree(this.child);
    this.child = null;
    this.sessionId = null;
    this.busy = false;
  }

  private fail(error: Error): void {
    if (this.closed) return;
    this.closed = true;
    this.releaseCommunicationRegistration();
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    // The first attempt of a retryable startup failure stays silent; the retry
    // either succeeds or reports the error once.
    if (this.suppressFailureEvents) {
      this.suppressedFailure = error;
      return;
    }
    this.reportFailure(error);
  }

  private reportFailure(error: Error): void {
    this.emitStatus("error", error.message);
    this.emit({ type: "agent_error", roomId: this.roomId, agentId: this.agentId, message: error.message });
  }

  private emitStatus(status: "offline" | "connecting" | "online" | "busy" | "error", detail = ""): void {
    this.emit({ type: "agent_status", roomId: this.roomId, agentId: this.agentId, status, detail });
  }

  private releaseCommunicationRegistration(): void {
    this.communicationRegistration?.dispose();
    this.communicationRegistration = null;
  }

  private async applyInitialConfiguration(): Promise<void> {
    if (!this.sessionId) return;
    let catalog = this.modelCatalog;
    const requestedModel = this.agent.model.trim();
    if (requestedModel && catalog.optionId && catalog.currentValue !== requestedModel) {
      const requestedOption = catalog.options.find((option) => option.value === requestedModel);
      if (!requestedOption) {
        throw new Error(`${this.agent.harnessName} 未公布模型「${requestedModel}」，无法应用该模型。请刷新模型列表并选择服务端提供的选项。`);
      }
      const result = await this.request("session/set_config_option", {
        sessionId: this.sessionId,
        configId: catalog.optionId,
        value: requestedOption.configValue ?? requestedOption.value
      }, 60000);
      this.updateModelCatalog(result.configOptions);
      catalog = this.modelCatalog;
    }

    const requestedEffort = this.agent.reasoningEffort?.trim();
    if (!requestedEffort) return;
    const reasoningOption = catalog.reasoningOption;
    // Model and reasoning configuration are optional ACP session capabilities.
    // Leave the Harness default in place when the server does not advertise one.
    if (!reasoningOption?.optionId) return;
    if (!reasoningOption.options.some((option) => option.value === requestedEffort)) {
      throw new Error(`${this.agent.harnessName} 当前模型未公布推理档位「${requestedEffort}」，无法应用该设置。请为此模型选择服务端提供的推理档位，或使用服务端默认值。`);
    }
    const result = await this.request("session/set_config_option", {
      sessionId: this.sessionId,
      configId: reasoningOption.optionId,
      value: requestedEffort
    }, 60000);
    this.updateModelCatalog(result.configOptions);
  }

  private updateModelCatalog(configOptions: unknown): void {
    const entries = Array.isArray(configOptions) ? configOptions as Array<Record<string, any>> : [];
    const modelOption = entries.find((entry) => entry?.type === "select" &&
      (entry.category === "model" || /model|模型/i.test(String(entry.id ?? "") + " " + String(entry.name ?? ""))));
    const values = Array.isArray(modelOption?.options) ? modelOption.options : [];
    const rawCurrentValue = typeof modelOption?.currentValue === "string" ? modelOption.currentValue : this.agent.model;
    const currentSelection = parseModelSelection(rawCurrentValue);
    const options: AgentModelOption[] = values.flatMap((entry: Record<string, any>) => {
      const groupProvider = typeof entry?.group === "string" ? entry.group : null;
      const choices = Array.isArray(entry?.options) ? entry.options : [entry];
      return choices.flatMap((choice: Record<string, any>) => {
        if (typeof choice?.value !== "string" || typeof choice?.name !== "string") return [];
        const selection = parseModelSelection(choice.value, groupProvider);
        if (currentSelection.providerId && selection.providerId && selection.providerId !== currentSelection.providerId) return [];
        return [{
          value: selection.modelId,
          name: choice.name,
          ...(typeof choice.description === "string" ? { description: choice.description } : {}),
          configValue: choice.value,
          ...(selection.providerId ? { providerId: selection.providerId } : {})
        }];
      });
    });
    const reasoningConfig = entries.find((entry) => entry?.type === "select" &&
      (entry.category === "thought_level" || /reasoning|thought|推理/i.test(String(entry.id ?? "") + " " + String(entry.name ?? ""))));
    const reasoningChoices = Array.isArray(reasoningConfig?.options) ? reasoningConfig.options : [];
    const reasoningOptions: AgentModelOption[] = reasoningChoices.flatMap((entry: Record<string, any>) => {
      const choices = Array.isArray(entry?.options) ? entry.options : [entry];
      return choices.flatMap((choice: Record<string, any>) =>
        typeof choice?.value === "string" && typeof choice?.name === "string"
          ? [{ value: choice.value, name: choice.name, ...(typeof choice.description === "string" ? { description: choice.description } : {}) }]
          : []
      );
    });
    this.modelCatalog = {
      optionId: typeof modelOption?.id === "string" ? modelOption.id : null,
      currentValue: currentSelection.modelId,
      options,
      advertised: options.length > 0,
      reasoningOption: typeof reasoningConfig?.id === "string" ? {
        optionId: reasoningConfig.id,
        currentValue: typeof reasoningConfig.currentValue === "string" ? reasoningConfig.currentValue : "",
        options: reasoningOptions,
        advertised: reasoningOptions.length > 0
      } : null
    };
  }
}
