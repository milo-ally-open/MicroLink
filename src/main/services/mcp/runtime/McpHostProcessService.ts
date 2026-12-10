import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createInterface } from "node:readline";
import type { AgentId } from "../../../../shared/contracts/agent";
import type { AppLanguage } from "../../../../shared/contracts/application";
import type { NodeRuntime } from "../../../utils/nodeRuntime";
import type { McpApplicationApiService, McpApplicationRegistration } from "./McpApplicationApiService";
import type { AgentToolServerPort, AgentToolServerRegistration } from "../../../../core/application/ports/AgentToolServerPort";
import type { PluginMcpToolDefinition } from "../../../../shared/contracts/plugins";

interface ControlResponse { type: "response"; id: string; result?: any; error?: string }
interface PendingRequest { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }
interface RegistrationRecord { token: string; context: McpApplicationRegistration; pluginTools: PluginMcpToolDefinition[] }

const CONTROL_TIMEOUT_MS = 15_000;

/** Electron-main-side lifecycle and control adapter for the standalone MCP Host process. */
export class McpHostProcessService implements AgentToolServerPort {
  private readonly nodeRuntime: NodeRuntime | null;
  private readonly entryPath: string;
  private readonly applicationApi: McpApplicationApiService;
  private readonly getPluginTools: () => PluginMcpToolDefinition[];
  private readonly onUnexpectedExit: (registrations: McpApplicationRegistration[], exitCode: number | null) => void;
  private child: ChildProcessWithoutNullStreams | null = null;
  private endpoint: string | null = null;
  private startPromise: Promise<string> | null = null;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly registrations = new Map<string, RegistrationRecord>();
  private intentionalStop = false;
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  constructor(options: {
    nodeRuntime: NodeRuntime | null;
    entryPath: string;
    applicationApi: McpApplicationApiService;
    getPluginTools?: () => PluginMcpToolDefinition[];
    onUnexpectedExit?: (registrations: McpApplicationRegistration[], exitCode: number | null) => void;
  }) {
    this.nodeRuntime = options.nodeRuntime;
    this.entryPath = options.entryPath;
    this.applicationApi = options.applicationApi;
    this.getPluginTools = options.getPluginTools ?? (() => []);
    this.onUnexpectedExit = options.onUnexpectedExit ?? (() => undefined);
  }

  getStatus(): { running: boolean; endpoint: string | null; registrations: Array<{ roomId: string; agentId: AgentId }> } {
    return {
      running: Boolean(this.child && !this.child.killed && this.endpoint),
      endpoint: this.endpoint,
      registrations: [...this.registrations.values()].map(({ context }) => ({ roomId: context.roomId, agentId: context.agentId }))
    };
  }

  async start(): Promise<string> { return this.ensureStarted(); }

  async registerAgent(roomId: string, workspaceId: string, agentId: AgentId, enabledTools: readonly string[] = [], language: AppLanguage = "en", suppliedPluginTools?: readonly PluginMcpToolDefinition[]): Promise<AgentToolServerRegistration> {
    const endpoint = await this.ensureStarted();
    const registrationId = randomUUID();
    const pluginTools = [...(suppliedPluginTools ?? this.getPluginTools())];
    const combinedEnabledTools = [...new Set([...enabledTools, ...pluginTools.map(({ pluginId, id }) => `plugin_${pluginId.replaceAll("-", "_")}__${id.replaceAll("-", "_")}`)])];
    const context: McpApplicationRegistration = { roomId, workspaceId, agentId, language, enabledTools: combinedEnabledTools };
    const result = await this.request("register", { registrationId, roomId, workspaceId, agentId, enabledTools: combinedEnabledTools, language, pluginTools }) as { mcpServers?: AgentToolServerRegistration["mcpServers"] };
    const mcpServers = result.mcpServers ?? [];
    const token = mcpServers[0]?.headers.find(({ name }) => name.toLowerCase() === "authorization")?.value.replace(/^Bearer\s+/i, "");
    if (!token) {
      void this.request("unregister", { registrationId }).catch(() => undefined);
      throw new Error("The MCP Host returned a registration without an authorization token.");
    }
    this.applicationApi.register(token, context, pluginTools);
    this.registrations.set(registrationId, { token, context, pluginTools });
    const currentPluginTools = (): PluginMcpToolDefinition[] => this.registrations.get(registrationId)?.pluginTools ?? pluginTools;
    let disposed = false;
    return {
      mcpServers: mcpServers.map((server) => ({ ...server, url: endpoint })),
      updateTools: async (nextTools) => {
        if (disposed) throw new Error("MCP session registration has expired.");
        // Plugin tools can be registered after this ACP session starts. Read the
        // live registration instead of the initial snapshot captured above, or
        // the next Skill/tool-group update silently disables freshly-added tools.
        const normalized = [...new Set([...nextTools, ...currentPluginTools().map(({ pluginId, id }) => `plugin_${pluginId.replaceAll("-", "_")}__${id.replaceAll("-", "_")}`)])];
        await this.request("update-tools", { registrationId, enabledTools: normalized });
        this.applicationApi.updateTools(token, normalized);
        context.enabledTools = normalized;
      },
      updatePluginTools: async (nextPluginTools) => {
        if (disposed) throw new Error("MCP session registration has expired.");
        await this.request("update-plugin-tools", { registrationId, pluginTools: [...nextPluginTools] });
        this.applicationApi.updatePluginTools(token, nextPluginTools);
        const current = this.registrations.get(registrationId);
        if (current) current.pluginTools = [...nextPluginTools];
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.applicationApi.unregister(token);
        this.registrations.delete(registrationId);
        void this.request("unregister", { registrationId }).catch(() => undefined);
      }
    };
  }

  async updatePluginTools(pluginTools: readonly PluginMcpToolDefinition[]): Promise<void> {
    await Promise.all([...this.registrations.entries()].map(async ([registrationId, record]) => {
      try {
        await this.request("update-plugin-tools", { registrationId, pluginTools: [...pluginTools] });
        this.applicationApi.updatePluginTools(record.token, pluginTools);
        record.pluginTools = [...pluginTools];
      } catch (error) { console.warn("Could not refresh active session plugin MCP tools:", error instanceof Error ? error.message : String(error)); }
    }));
  }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.intentionalStop = true;
    for (const record of this.registrations.values()) this.applicationApi.unregister(record.token);
    this.registrations.clear();
    const child = this.child;
    if (!child) {
      const startup = this.startPromise;
      this.disposePromise = (async () => {
        // Startup may still be waiting for the loopback API to bind. Let it
        // observe `disposed` before closing the API, so it cannot spawn an
        // orphan Host after shutdown has already completed.
        if (startup) await startup.catch(() => undefined);
        await this.applicationApi.dispose();
      })();
      return this.disposePromise;
    }
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("MCP Host is shutting down."));
    }
    this.pending.clear();
    const exited = new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve();
      else child.once("exit", () => resolve());
    });
    const gracefulKillTimer = setTimeout(() => child.kill(), 2500);
    const forcedKillTimer = setTimeout(() => child.kill("SIGKILL"), 3000);
    this.disposePromise = (async () => {
      void this.request("shutdown", {}).catch(() => child.kill());
      await exited;
      clearTimeout(gracefulKillTimer);
      clearTimeout(forcedKillTimer);
      await this.applicationApi.dispose();
    })();
    return this.disposePromise;
  }

  private ensureStarted(): Promise<string> {
    if (this.disposed) return Promise.reject(new Error("MCP Host process service has been disposed."));
    if (this.endpoint && this.child && !this.child.killed) return Promise.resolve(this.endpoint);
    if (this.startPromise) return this.startPromise;
    if (!this.nodeRuntime) return Promise.reject(new Error("A compatible Node.js runtime is required to start the MCP Host."));
    this.intentionalStop = false;
    this.startPromise = this.startProcess().finally(() => { this.startPromise = null; });
    return this.startPromise;
  }

  private async startProcess(): Promise<string> {
    const api = await this.applicationApi.start();
    if (this.disposed) throw new Error("MCP Host process service has been disposed.");
    const child = spawn(this.nodeRuntime!.path, [this.entryPath], {
      cwd: path.dirname(this.entryPath),
      env: {
        ...mcpHostEnvironment(),
        ...(this.nodeRuntime!.source === "electron" ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
        VIBESTUDIO_MCP_APPLICATION_API_ENDPOINT: api.endpoint,
        VIBESTUDIO_MCP_APPLICATION_API_TOKEN: api.token
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: false
    });
    this.child = child;
    const ready = new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("The MCP Host did not become ready within 15 seconds.")), CONTROL_TIMEOUT_MS);
      timeout.unref();
      const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
      lines.on("line", (line) => {
        let message: any;
        try { message = JSON.parse(line); } catch { return; }
        if (message.type === "ready" && message.protocolVersion !== 1) {
          clearTimeout(timeout);
          reject(new Error("MCP Host control protocol version is incompatible with this VibeStudio build."));
          return;
        }
        if (message.type === "ready" && typeof message.endpoint === "string") {
          clearTimeout(timeout);
          this.endpoint = message.endpoint;
          resolve(message.endpoint);
          return;
        }
        if (message.type === "response") this.receiveResponse(message as ControlResponse);
      });
      child.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.once("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`MCP Host exited during startup with code ${code ?? "unknown"}.`));
      });
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const detail = chunk.toString("utf8").trim();
      if (detail) console.error("MCP Host:", detail.slice(0, 4000));
    });
    child.once("exit", (code) => this.handleExit(child, code));
    try { return await ready; }
    catch (error) {
      child.kill();
      throw error;
    }
  }

  private request(command: string, payload: Record<string, unknown>): Promise<unknown> {
    const child = this.child;
    if (!child || child.killed || !child.stdin.writable) return Promise.reject(new Error("MCP Host is not running."));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP Host control request '${command}' timed out.`));
      }, CONTROL_TIMEOUT_MS);
      timer.unref();
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, command, ...payload })}\n`, (error) => {
        if (!error) return;
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }

  private receiveResponse(message: ControlResponse): void {
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error(message.error));
    else pending.resolve(message.result);
  }

  private handleExit(child: ChildProcessWithoutNullStreams, exitCode: number | null): void {
    if (child !== this.child) return;
    this.child = null;
    this.endpoint = null;
    this.startPromise = null;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("MCP Host exited before completing the request."));
    }
    this.pending.clear();
    const previous = [...this.registrations.values()];
    this.registrations.clear();
    for (const registration of previous) this.applicationApi.unregister(registration.token);
    if (!this.intentionalStop && previous.length) this.onUnexpectedExit(previous.map(({ context }) => context), exitCode);
  }
}

function mcpHostEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  const allowed = process.platform === "win32"
    ? ["PATH", "Path", "SystemRoot", "WINDIR", "SystemDrive", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]
    : ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "XDG_RUNTIME_DIR"];
  for (const name of allowed) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}
