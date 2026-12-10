import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { NodeRuntime } from "../../utils/nodeRuntime";
import type { PluginManifest, PluginMcpToolDefinition, PluginRuntimeEvent } from "../../../shared/contracts/plugins";

interface RuntimeMessage { type?: string; id?: string; command?: string; pluginId?: string; toolId?: string; tool?: Omit<PluginMcpToolDefinition, "pluginId">; actionId?: string; serviceId?: string; methods?: string[]; targetPluginId?: string; method?: string; args?: unknown[]; eventName?: string; payload?: unknown; url?: string; level?: "info" | "warn" | "error"; message?: string; result?: unknown; error?: string }
interface PendingRequest { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }
interface PluginProcess { manifest: PluginManifest; directory: string; child: ChildProcessWithoutNullStreams; tools: Map<string, PluginMcpToolDefinition>; actions: Set<string>; services: Map<string, Set<string>>; events: Set<string>; pending: Map<string, PendingRequest>; ready: Promise<void>; readyResolve(): void; readyReject(error: Error): void; stopping: boolean; status: "starting" | "running" }

const REQUEST_TIMEOUT_MS = 30_000;
const START_TIMEOUT_MS = 20_000;

/** Cordis-inspired package lifecycle host. Each Node package runs in its own current-user process. */
export class PluginRuntimeService {
  private readonly nodeRuntime: NodeRuntime;
  private readonly hostEntryPath: string;
  private readonly records = new Map<string, PluginProcess>();
  private readonly listeners = new Set<(event: PluginRuntimeEvent) => void>();
  private readonly serviceProviders = new Map<string, string>();

  constructor(options: { nodeRuntime: NodeRuntime; hostEntryPath: string }) {
    this.nodeRuntime = options.nodeRuntime;
    this.hostEntryPath = options.hostEntryPath;
  }

  subscribe(listener: (event: PluginRuntimeEvent) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  getStatus(pluginId: string): "running" | "stopped" | "starting" | "error" { return this.records.get(pluginId)?.status ?? "stopped"; }
  listTools(): PluginMcpToolDefinition[] { return [...this.records.values()].flatMap(({ tools }) => [...tools.values()]); }
  hasPlugin(pluginId: string): boolean { return this.records.has(pluginId); }

  async activate(manifest: PluginManifest, directory: string): Promise<void> {
    if (this.records.has(manifest.id)) await this.deactivate(manifest.id);
    const child = spawn(this.nodeRuntime.path, [...(this.hostEntryPath.endsWith(".ts") ? ["--experimental-strip-types"] : []), this.hostEntryPath, directory], {
      // Keep the child working directory outside its package so Windows can hot-remove or replace it.
      // The entry point is loaded from the resolved package path, so package module resolution is unchanged.
      cwd: os.tmpdir(),
      env: { ...process.env, ...(this.nodeRuntime.source === "electron" ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: false
    });
    let readyResolve!: () => void;
    let readyReject!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    const record: PluginProcess = { manifest, directory, child, tools: new Map(), actions: new Set(), services: new Map(), events: new Set(), pending: new Map(), ready, readyResolve, readyReject, stopping: false, status: "starting" };
    this.records.set(manifest.id, record);
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => {
      let message: RuntimeMessage;
      try { message = JSON.parse(line) as RuntimeMessage; } catch { return; }
      this.handleMessage(record, message);
    });
    child.stderr.on("data", (chunk: Buffer) => this.publishLog(manifest.id, "error", chunk.toString("utf8").trim()));
    child.once("error", (error) => readyReject(error));
    child.once("exit", (code) => this.handleExit(record, code));
    const timer = setTimeout(() => readyReject(new Error(`Plugin '${manifest.id}' did not start within ${START_TIMEOUT_MS / 1000} seconds.`)), START_TIMEOUT_MS);
    timer.unref();
    try {
      await ready;
      assertDeclaredMcpTools(record);
    }
    catch (error) { await this.deactivate(manifest.id); throw error; }
    finally { clearTimeout(timer); }
    this.publishChanged();
  }

  async invokeTool(pluginId: string, toolId: string, input: unknown): Promise<unknown> {
    const record = this.records.get(pluginId);
    if (!record || !record.tools.has(toolId)) throw new Error(`Plugin MCP tool '${pluginId}/${toolId}' is unavailable.`);
    return this.request(record, { command: "invoke-tool", toolId, input });
  }

  async invokeAction(pluginId: string, actionId: string, input: unknown): Promise<unknown> {
    const record = this.records.get(pluginId);
    if (!record || !record.actions.has(actionId)) throw new Error(`Plugin UI action '${pluginId}/${actionId}' is unavailable.`);
    return this.request(record, { command: "invoke-action", actionId, input });
  }

  async emit(eventName: string, payload: unknown): Promise<void> {
    for (const record of this.records.values()) if (record.events.has(eventName)) record.child.stdin.write(`${JSON.stringify({ command: "event", eventName, payload })}\n`);
  }

  async deactivate(pluginId: string): Promise<void> {
    const record = this.records.get(pluginId);
    if (!record) return;
    record.stopping = true;
    this.records.delete(pluginId);
    for (const [serviceKey, provider] of this.serviceProviders) if (provider === pluginId) this.serviceProviders.delete(serviceKey);
    for (const pending of record.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(`Plugin '${pluginId}' is unloading.`)); }
    record.pending.clear();
    const child = record.child;
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      const killTimer = setTimeout(() => child.kill(), 1500);
      const forceTimer = setTimeout(() => child.kill("SIGKILL"), 2500);
      killTimer.unref(); forceTimer.unref();
      try { await this.request(record, { command: "shutdown" }, 3000).catch(() => undefined); await exited; }
      finally { clearTimeout(killTimer); clearTimeout(forceTimer); }
    }
    this.publishChanged();
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.records.keys()].map((pluginId) => this.deactivate(pluginId)));
    this.listeners.clear();
  }

  private handleMessage(record: PluginProcess, message: RuntimeMessage): void {
    switch (message.type) {
      case "ready": record.status = "running"; record.readyResolve(); this.publishChanged(); return;
      case "startup-error": record.readyReject(new Error(message.message ?? "Plugin activation failed.")); return;
      case "response": {
        const pending = message.id ? record.pending.get(message.id) : undefined;
        if (!pending) return;
        record.pending.delete(message.id!); clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(message.error)); else pending.resolve(message.result);
        return;
      }
      case "register-tool": {
        const tool = message.tool;
        if (!tool || !validIdentifier(tool.id) || !isJsonSchema(tool.inputSchema)) { this.publishLog(record.manifest.id, "error", "Ignored an invalid MCP tool registration."); return; }
        record.tools.set(tool.id, { ...tool, pluginId: record.manifest.id });
        this.publishChanged(); return;
      }
      case "unregister-tool": if (message.toolId) { record.tools.delete(message.toolId); this.publishChanged(); } return;
      case "register-action": if (message.actionId && validIdentifier(message.actionId)) record.actions.add(message.actionId); return;
      case "unregister-action": if (message.actionId) record.actions.delete(message.actionId); return;
      case "provide": {
        if (!message.serviceId || !validIdentifier(message.serviceId)) return;
        record.services.set(message.serviceId, new Set((message.methods ?? []).filter(validIdentifier)));
        this.serviceProviders.set(`${record.manifest.id}/${message.serviceId}`, record.manifest.id);
        return;
      }
      case "unprovide": if (message.serviceId) { record.services.delete(message.serviceId); this.serviceProviders.delete(`${record.manifest.id}/${message.serviceId}`); } return;
      case "listen": if (message.eventName) record.events.add(message.eventName); return;
      case "unlisten": if (message.eventName) record.events.delete(message.eventName); return;
      case "emit": if (message.eventName) void this.emit(message.eventName, message.payload); return;
      case "service-call": void this.dispatchServiceCall(record, message); return;
      case "open-browser": void this.dispatchBrowserOpen(record, message); return;
      case "log": if (message.message) this.publishLog(record.manifest.id, message.level ?? "info", message.message); return;
      default: return;
    }
  }

  private async dispatchServiceCall(source: PluginProcess, message: RuntimeMessage): Promise<void> {
    const providerId = message.targetPluginId;
    const serviceId = message.serviceId;
    const method = message.method;
    try {
      const provider = providerId && serviceId && method ? this.records.get(providerId) : undefined;
      if (!provider || !provider.services.get(serviceId!)?.has(method!)) throw new Error("Requested plugin service is not available.");
      const result = await this.request(provider, { command: "invoke-service", serviceId, method, serviceArgs: message.args }, REQUEST_TIMEOUT_MS);
      source.child.stdin.write(`${JSON.stringify({ type: "response", id: message.id, result })}\n`);
    } catch (error) { source.child.stdin.write(`${JSON.stringify({ type: "response", id: message.id, error: error instanceof Error ? error.message : String(error) })}\n`); }
  }

  private dispatchBrowserOpen(record: PluginProcess, message: RuntimeMessage): void {
    const respond = (result?: unknown, error?: string) => {
      if (!message.id) return;
      record.child.stdin.write(`${JSON.stringify({ type: "response", id: message.id, ...(error ? { error } : { result }) })}\n`);
    };
    try {
      if (!message.id || typeof message.url !== "string" || message.url.length > 2048) throw new Error("Invalid VibeStudio Browser request.");
      const url = new URL(message.url);
      if (url.protocol !== "https:" || url.username || url.password || !record.manifest.browserOrigins?.includes(url.origin)) {
        throw new Error("The plugin has not declared permission to open this HTTPS origin in VibeStudio Browser.");
      }
      for (const listener of this.listeners) {
        try { listener({ type: "browser-open-request", pluginId: record.manifest.id, url: url.href }); }
        catch { /* Browser request observers cannot break a plugin process. */ }
      }
      respond({ queued: true, url: url.href });
    } catch (error) {
      respond(undefined, error instanceof Error ? error.message : String(error));
    }
  }

  private request(record: PluginProcess, payload: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<unknown> {
    const child = record.child;
    if (child.exitCode !== null || child.signalCode !== null || !child.stdin.writable) return Promise.reject(new Error(`Plugin '${record.manifest.id}' is not running.`));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { record.pending.delete(id); reject(new Error(`Plugin '${record.manifest.id}' request timed out.`)); }, timeoutMs);
      timer.unref(); record.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`, (error) => { if (!error) return; clearTimeout(timer); record.pending.delete(id); reject(error); });
    });
  }

  private handleExit(record: PluginProcess, code: number | null): void {
    if (this.records.get(record.manifest.id) === record) this.records.delete(record.manifest.id);
    for (const pending of record.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(`Plugin '${record.manifest.id}' exited before replying.`)); }
    record.pending.clear();
    if (!record.stopping && code !== 0) this.publishLog(record.manifest.id, "error", `Plugin process exited with code ${code ?? "unknown"}.`);
    this.publishChanged();
  }

  private publishLog(pluginId: string, level: "info" | "warn" | "error", message: string): void {
    if (!message) return;
    const event: PluginRuntimeEvent = { type: "log", pluginId, level, message: message.slice(0, 4000), createdAt: Date.now() };
    for (const listener of this.listeners) { try { listener(event); } catch { /* Observers cannot break a plugin process. */ } }
  }

  private publishChanged(): void {
    const catalog: PluginRuntimeEvent = { type: "changed", catalog: { revision: Date.now(), plugins: [...this.records.values()].map(({ manifest, tools }) => ({ ...manifest, enabled: true, status: "running", mcpTools: [...tools.values()] })) } };
    for (const listener of this.listeners) { try { listener(catalog); } catch { /* Observers cannot break a plugin process. */ } }
  }
}

function validIdentifier(value: string): boolean { return /^[a-z0-9][a-z0-9-]{0,63}$/.test(value); }
function isJsonSchema(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value) && JSON.stringify(value).length <= 32_000); }
function assertDeclaredMcpTools(record: PluginProcess): void {
  // Preserve existing packages; the strict contract applies to scaffolds that opt into it.
  if (record.manifest.packageContractVersion !== 1) return;
  const declared = new Set(record.manifest.mcpGroups?.flatMap(({ toolIds }) => toolIds) ?? []);
  const registered = new Set(record.tools.keys());
  const missing = [...declared].filter((toolId) => !registered.has(toolId));
  const undeclared = [...registered].filter((toolId) => !declared.has(toolId));
  if (missing.length || undeclared.length) {
    const details = [
      ...(missing.length ? [`declared but not registered: ${missing.join(", ")}`] : []),
      ...(undeclared.length ? [`registered but not assigned to an MCP group: ${undeclared.join(", ")}`] : [])
    ].join("; ");
    throw new Error(`Plugin '${record.manifest.id}' MCP group contract is invalid (${details}).`);
  }
}
