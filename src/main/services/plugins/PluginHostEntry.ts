import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { readFile } from "node:fs/promises";

interface PluginToolDefinition {
  id: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
interface Request { id?: string; type?: string; command?: string; toolId?: string; actionId?: string; serviceId?: string; method?: string; serviceArgs?: unknown[]; input?: unknown; eventName?: string; payload?: unknown; result?: unknown; error?: string }
type Handler = (input: any, context: { pluginId: string; signal: AbortSignal }) => unknown | Promise<unknown>;

const pluginRoot = process.argv[2];
if (!pluginRoot) throw new Error("Plugin Host requires a package directory.");
const pendingServices = new Map<string, Array<{ resolve(value: unknown): void; reject(error: Error): void }>>();
const toolHandlers = new Map<string, Handler>();
const actionHandlers = new Map<string, Handler>();
const serviceHandlers = new Map<string, Map<string, Handler>>();
const eventHandlers = new Map<string, Set<(payload: unknown) => void>>();
const disposers: Array<() => void | Promise<void>> = [];
const abortController = new AbortController();
const pluginId = path.basename(pluginRoot);
let shuttingDown = false;

for (const level of ["log", "info", "warn", "error"] as const) {
  console[level] = (...values: unknown[]) => send({ type: "log", level: level === "log" ? "info" : level, message: values.map(stringify).join(" ") });
}

const api = {
  pluginId,
  log(level: "info" | "warn" | "error", message: string) { send({ type: "log", level, message: String(message).slice(0, 4000) }); },
  openBrowser(url: string) {
    if (typeof url !== "string" || url.length > 2048) return Promise.reject(new TypeError("Browser URL must be at most 2048 characters."));
    let target: URL;
    try { target = new URL(url); } catch { return Promise.reject(new TypeError("Browser URL must be absolute.")); }
    if (target.protocol !== "https:" || target.username || target.password) return Promise.reject(new TypeError("The VibeStudio Browser only accepts HTTPS URLs without credentials."));
    return requestBrowserOpen(target.href);
  },
  registerTool(definition: PluginToolDefinition, handler: Handler) {
    validateIdentifier(definition?.id, "MCP tool");
    validateHandler(handler);
    if (toolHandlers.has(definition.id)) throw new Error(`Duplicate plugin MCP tool '${definition.id}'.`);
    const tool = { id: definition.id, name: String(definition.name ?? "").slice(0, 80), description: String(definition.description ?? "").slice(0, 4000), inputSchema: definition.inputSchema };
    validateTool(tool);
    toolHandlers.set(tool.id, handler);
    disposers.push(() => { toolHandlers.delete(tool.id); send({ type: "unregister-tool", toolId: tool.id }); });
    send({ type: "register-tool", tool });
  },
  registerAction(id: string, handler: Handler) {
    validateIdentifier(id, "UI action");
    validateHandler(handler);
    if (actionHandlers.has(id)) throw new Error(`Duplicate plugin UI action '${id}'.`);
    actionHandlers.set(id, handler);
    send({ type: "register-action", actionId: id });
    disposers.push(() => { actionHandlers.delete(id); send({ type: "unregister-action", actionId: id }); });
  },
  provide(serviceId: string, methods: Record<string, Handler>) {
    validateIdentifier(serviceId, "service");
    if (!methods || typeof methods !== "object" || Array.isArray(methods)) throw new Error("Plugin services must be objects containing methods.");
    const service = new Map<string, Handler>();
    for (const [method, handler] of Object.entries(methods)) { validateIdentifier(method, "service method"); validateHandler(handler); service.set(method, handler); }
    serviceHandlers.set(serviceId, service);
    send({ type: "provide", serviceId, methods: [...service.keys()] });
    disposers.push(() => { serviceHandlers.delete(serviceId); send({ type: "unprovide", serviceId }); });
  },
  inject(targetPluginId: string, serviceId: string) {
    validateIdentifier(targetPluginId, "plugin dependency"); validateIdentifier(serviceId, "service");
    return new Proxy({}, { get: (_target, method) => typeof method === "string" ? (...args: unknown[]) => requestService(targetPluginId, serviceId, method, args) : undefined });
  },
  on(eventName: string, handler: (payload: unknown) => void) {
    validateEventName(eventName);
    if (typeof handler !== "function") throw new Error("Plugin event handlers must be functions.");
    const listeners = eventHandlers.get(eventName) ?? new Set();
    listeners.add(handler); eventHandlers.set(eventName, listeners);
    send({ type: "listen", eventName });
    disposers.push(() => { listeners.delete(handler); if (!listeners.size) { eventHandlers.delete(eventName); send({ type: "unlisten", eventName }); } });
  },
  emit(eventName: string, payload: unknown) { validateEventName(eventName); send({ type: "emit", eventName, payload }); },
  effect(disposer: () => void | Promise<void>) { validateHandler(disposer); disposers.push(disposer); }
};

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => { void handleLine(line); });
process.once("SIGTERM", () => { void shutdown(); });
process.once("SIGINT", () => { void shutdown(); });

try {
  const packageJson = JSON.parse(await readFile(path.join(pluginRoot, "package.json"), "utf8")) as { main?: string };
  if (!packageJson.main) throw new Error("Plugin package.json must declare main.");
  const entry = await import(pathToFileURL(path.resolve(pluginRoot, packageJson.main)).href);
  const activate = entry.activate ?? entry.default?.activate ?? (typeof entry.default === "function" ? entry.default : undefined);
  if (typeof activate !== "function") throw new Error("Plugin entry must export activate(api) or a default activate function.");
  const dispose = await activate(api);
  if (typeof dispose === "function") disposers.push(dispose);
  send({ type: "ready", pluginId });
} catch (error) {
  send({ type: "startup-error", pluginId, message: messageOf(error) });
  process.exitCode = 1;
}

async function handleLine(line: string): Promise<void> {
  let message: Request;
  try { message = JSON.parse(line) as Request; } catch { return; }
  if (!message.id) {
    if (message.command === "event" && typeof message.eventName === "string") {
      for (const handler of eventHandlers.get(message.eventName) ?? []) { try { handler(message.payload); } catch (error) { api.log("error", messageOf(error)); } }
    }
    return;
  }
  if (message.type === "response") {
    const pending = pendingServices.get(message.id);
    pendingServices.delete(message.id);
    for (const item of pending ?? []) message.error ? item.reject(new Error(message.error)) : item.resolve(message.result);
    return;
  }
  try {
    let result: unknown;
    if (message.command === "invoke-tool" && message.toolId && toolHandlers.has(message.toolId)) result = await toolHandlers.get(message.toolId)!(message.input, { pluginId, signal: abortController.signal });
    else if (message.command === "invoke-action" && message.actionId && actionHandlers.has(message.actionId)) result = await actionHandlers.get(message.actionId)!(message.input, { pluginId, signal: abortController.signal });
    else if (message.command === "invoke-service" && message.serviceId && message.method && message.serviceArgs) {
      const handler = serviceHandlers.get(message.serviceId)?.get(message.method);
      if (!handler) throw new Error(`Unknown plugin service method '${message.serviceId}.${message.method}'.`);
      result = await handler(message.serviceArgs, { pluginId, signal: abortController.signal });
    } else if (message.command === "shutdown") { await shutdown(); result = { stopped: true }; }
    else throw new Error("Unknown Plugin Host command.");
    send({ type: "response", id: message.id, result });
  } catch (error) { send({ type: "response", id: message.id, error: messageOf(error) }); }
}

async function requestService(targetPluginId: string, serviceId: string, method: string, args: unknown[]): Promise<unknown> {
  const id = `svc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pendingServices.delete(id); reject(new Error("Plugin service call timed out.")); }, 30_000);
    pendingServices.set(id, [{ resolve: (value) => { clearTimeout(timer); resolve(value); }, reject: (error) => { clearTimeout(timer); reject(error); } }]);
    send({ type: "service-call", id, targetPluginId, serviceId, method, args });
  });
}

function requestBrowserOpen(url: string): Promise<unknown> {
  const id = `browser-${randomUUID()}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pendingServices.delete(id); reject(new Error("VibeStudio Browser request timed out.")); }, 30_000);
    pendingServices.set(id, [{ resolve: (value) => { clearTimeout(timer); resolve(value); }, reject: (error) => { clearTimeout(timer); reject(error); } }]);
    send({ type: "open-browser", id, url });
  });
}

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  abortController.abort(new Error("Plugin is unloading."));
  for (const dispose of disposers.splice(0).reverse()) { try { await dispose(); } catch (error) { api.log("error", `Plugin cleanup failed: ${messageOf(error)}`); } }
  send({ type: "stopped", pluginId });
  if (process.stdin.readable) input.close();
  setTimeout(() => process.exit(0), 25);
}

function send(value: unknown): void { process.stdout.write(`${JSON.stringify(value)}\n`); }
function validateIdentifier(value: unknown, label: string): asserts value is string { if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) throw new Error(`Invalid ${label} ID.`); }
function validateEventName(value: unknown): asserts value is string { if (typeof value !== "string" || !/^[a-zA-Z][a-zA-Z0-9:._/-]{0,127}$/.test(value)) throw new Error("Invalid plugin event name."); }
function validateHandler(value: unknown): asserts value is Handler { if (typeof value !== "function") throw new Error("Plugin handlers must be functions."); }
function validateTool(value: PluginToolDefinition): void {
  if (!value.name || value.name.length > 80 || !value.description || value.description.length > 4000 || !value.inputSchema || typeof value.inputSchema !== "object" || Array.isArray(value.inputSchema)) throw new Error("Invalid plugin MCP tool definition.");
  if (JSON.stringify(value.inputSchema).length > 32_000) throw new Error("Plugin MCP tool schema is too large.");
}
function stringify(value: unknown): string { if (typeof value === "string") return value; try { return JSON.stringify(value); } catch { return String(value); } }
function messageOf(error: unknown): string { return (error instanceof Error ? error.message : String(error)).slice(0, 4000); }
