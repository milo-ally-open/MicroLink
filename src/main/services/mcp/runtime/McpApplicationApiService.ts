import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { CorePort } from "../../../../core/application/ports/CorePort";
import type { McpToolRegistration } from "../../../../core/application/mcp/McpToolApplicationService";
import { McpToolApplicationError } from "../../../../core/application/mcp/McpToolApplicationService.ts";
import { WORKSPACE_MCP_TOOLS, type WorkspaceMcpToolId } from "../../../../shared/workspaceMcpTools.ts";
import type { McpAuditPort } from "../../../../core/application/ports/McpAuditPort";
import { createWorkspaceMcpInputSchemaMap } from "./McpToolSchemas.ts";
import type { PluginMcpToolDefinition } from "../../../../shared/contracts/plugins";
import { VIBESTUDIO_MCP_TOOL_GROUPS } from "../../../../shared/mcpToolGroups.ts";

export type McpApplicationRegistration = McpToolRegistration;
type ApiRegistration = McpApplicationRegistration & { pluginTools: PluginMcpToolDefinition[] };

interface Invocation {
  registrationToken: string;
  toolId: string;
  input: unknown;
}

const API_PATH = "/internal/v1/mcp/invoke";
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const toolSchemas = createWorkspaceMcpInputSchemaMap();

/** Authenticated loopback API used by the isolated MCP Host to reach application capabilities. */
export class McpApplicationApiService {
  private readonly server: Server;
  private readonly token = randomBytes(32).toString("hex");
  private readonly registrations = new Map<string, ApiRegistration>();
  private port: number | null = null;
  private listening: Promise<void> | null = null;
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  private readonly getCore: () => CorePort;
  private readonly audit: McpAuditPort;
  private readonly invokePlugin: (pluginId: string, toolId: string, input: unknown) => Promise<unknown>;
  private readonly invokePluginCatalog: (toolId: string, input: Record<string, unknown>) => Promise<unknown>;

  constructor(getCore: () => CorePort, audit?: McpAuditPort, invokePlugin?: (pluginId: string, toolId: string, input: unknown) => Promise<unknown>, invokePluginCatalog?: (toolId: string, input: Record<string, unknown>) => Promise<unknown>) {
    this.getCore = getCore;
    this.audit = audit ?? { write: async () => undefined };
    this.invokePlugin = invokePlugin ?? (async () => { throw new Error("Plugin MCP runtime is unavailable."); });
    this.invokePluginCatalog = invokePluginCatalog ?? (async () => { throw new Error("Plugin catalog is unavailable."); });
    this.server = createServer((request, response) => { void this.handleRequest(request, response); });
    this.server.requestTimeout = 0;
    this.server.headersTimeout = 30_000;
  }

  async start(): Promise<{ endpoint: string; token: string }> {
    if (this.disposed) throw new Error("MCP application API has been disposed.");
    if (!this.listening) {
      this.listening = new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          this.server.off("listening", onListening);
          this.listening = null;
          reject(error);
        };
        const onListening = () => {
          this.server.off("error", onError);
          const address = this.server.address();
          if (!address || typeof address === "string") {
            this.listening = null;
            reject(new Error("Could not determine the local MCP application API port."));
            return;
          }
          this.port = address.port;
          resolve();
        };
        this.server.once("error", onError);
        this.server.once("listening", onListening);
        this.server.listen(0, "127.0.0.1");
      });
    }
    await this.listening;
    return { endpoint: `http://127.0.0.1:${this.port}${API_PATH}`, token: this.token };
  }

  register(token: string, context: McpApplicationRegistration, pluginTools: readonly PluginMcpToolDefinition[] = []): void {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Invalid MCP registration token.");
    this.registrations.set(token, { ...context, enabledTools: [...context.enabledTools], pluginTools: [...pluginTools] });
  }

  updateTools(token: string, enabledTools: readonly string[]): void {
    const registration = this.registrations.get(token);
    if (!registration) throw new Error("MCP session registration has expired.");
    registration.enabledTools = [...enabledTools];
  }

  updatePluginTools(token: string, pluginTools: readonly PluginMcpToolDefinition[]): void {
    const registration = this.registrations.get(token);
    if (!registration) throw new Error("MCP session registration has expired.");
    const previousNames = new Set(registration.pluginTools.map((tool) => pluginToolId(tool.pluginId, tool.id)));
    const nextNames = new Set(pluginTools.map((tool) => pluginToolId(tool.pluginId, tool.id)));
    registration.enabledTools = [...registration.enabledTools.filter((name) => !previousNames.has(name)), ...nextNames];
    registration.pluginTools = [...pluginTools];
  }

  unregister(token: string): void { this.registrations.delete(token); }

  dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.registrations.clear();
    this.port = null;
    this.listening = null;
    this.disposePromise = (async () => {
      if (this.server.listening) await new Promise<void>((resolve) => this.server.close(() => resolve()));
      await this.audit.flush?.();
    })();
    return this.disposePromise;
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== "POST" || (request.url ?? "").split("?", 1)[0] !== API_PATH) {
      response.writeHead(request.method === "POST" ? 404 : 405, { Allow: "POST" }).end();
      return;
    }
    if (!this.authorized(request.headers.authorization)) {
      response.writeHead(401, { "WWW-Authenticate": "Bearer" }).end();
      return;
    }
    const startedAt = Date.now();
    let auditContext: McpApplicationRegistration | null = null;
    let auditToolId = "";
    let auditOutcome: "succeeded" | "failed" = "failed";
    let auditErrorCode: string | undefined;
    try {
      const body = await readJson<Invocation>(request);
      const context = this.registrations.get(body.registrationToken);
      if (!context) {
        response.writeHead(401).end(JSON.stringify({ ok: false, error: { code: "REGISTRATION_EXPIRED", message: "MCP session registration has expired." } }));
        return;
      }
      auditContext = context;
      auditToolId = typeof body.toolId === "string" ? body.toolId : "invalid_tool_id";
      const pluginTool = context.pluginTools?.find((tool) => pluginToolId(tool.pluginId, tool.id) === body.toolId);
      if (pluginTool) {
        if (!context.enabledTools.includes(body.toolId)) throw new ApiError("TOOL_DISABLED", "Plugin MCP tool is not enabled for this Agent session.");
        const result = await this.invokePlugin(pluginTool.pluginId, pluginTool.id, body.input ?? {});
        auditOutcome = "succeeded";
        sendJson(response, 200, { ok: true, result });
        return;
      }
      const pluginManagementTools = VIBESTUDIO_MCP_TOOL_GROUPS.find((group) => group.id === "vibe-studio-plugin")!.tools;
      if ((pluginManagementTools as readonly string[]).includes(body.toolId)) {
        if (!context.enabledTools.includes(body.toolId)) throw new ApiError("TOOL_DISABLED", "Plugin management MCP tool is not enabled for this Agent session.");
        const schema = toolSchemas[body.toolId as keyof typeof toolSchemas];
        const parsed = schema.safeParse(body.input ?? {});
        if (!parsed.success) throw new ApiError("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid plugin management input.");
        const result = await this.invokePluginCatalog(body.toolId, parsed.data as Record<string, unknown>);
        auditOutcome = "succeeded";
        sendJson(response, 200, { ok: true, result });
        return;
      }
      if (!WORKSPACE_MCP_TOOLS.includes(body.toolId as (typeof WORKSPACE_MCP_TOOLS)[number])) throw new ApiError("UNKNOWN_TOOL", "Unknown VibeStudio MCP tool.");
      const toolId = body.toolId as WorkspaceMcpToolId;
      const schema = toolSchemas[toolId];
      const parsed = schema.safeParse(body.input ?? {});
      if (!parsed.success) throw new ApiError("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid MCP tool input.");
      const result = await this.getCore().invokeMcpTool(context, toolId, parsed.data as Record<string, unknown>);
      auditOutcome = "succeeded";
      sendJson(response, 200, { ok: true, result });
    } catch (error) {
      const apiError = error instanceof ApiError ? error
        : error instanceof McpToolApplicationError ? new ApiError(error.code, error.message)
          : new ApiError("TOOL_FAILED", error instanceof Error ? error.message : String(error));
      auditErrorCode = apiError.code;
      sendJson(response, 200, { ok: false, error: { code: apiError.code, message: apiError.message } });
    } finally {
      if (auditContext && auditToolId) {
        void this.audit.write({
          startedAt,
          durationMs: Math.max(0, Date.now() - startedAt),
          sourceAgentId: auditContext.agentId,
          roomId: auditContext.roomId,
          workspaceId: auditContext.workspaceId,
          toolId: auditToolId,
          outcome: auditOutcome,
          ...(auditErrorCode ? { errorCode: auditErrorCode } : {})
        }).catch((error: unknown) => console.error("Could not write the MCP audit record:", error instanceof Error ? error.message : String(error)));
      }
    }
  }

  private authorized(value: string | undefined): boolean {
    const supplied = value?.startsWith("Bearer ") ? Buffer.from(value.slice(7)) : Buffer.alloc(0);
    const expected = Buffer.from(this.token);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
}

function pluginToolId(pluginId: string, toolId: string): string { return `plugin_${pluginId.replaceAll("-", "_")}__${toolId.replaceAll("-", "_")}`; }

class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

async function readJson<T>(request: IncomingMessage): Promise<T> {
  const contentLength = Number(request.headers["content-length"] ?? 0);
  if (contentLength > MAX_REQUEST_BYTES) throw new ApiError("REQUEST_TOO_LARGE", "MCP application API request is too large.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > MAX_REQUEST_BYTES) throw new ApiError("REQUEST_TOO_LARGE", "MCP application API request is too large.");
    chunks.push(part);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T; }
  catch { throw new ApiError("INVALID_JSON", "Invalid JSON request body."); }
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}
