import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AgentId } from "../../../../shared/contracts/agent";
import type { AppLanguage } from "../../../../shared/contracts/application";
import { McpCommunicationService, DEFAULT_MCP_TOOLS } from "../groups/plan/McpCommunicationService";
import { McpWorkspaceService, WORKSPACE_MCP_SERVER_ID, type WorkspaceMcpContext } from "./McpWorkspaceService";
import type { McpQuestionService } from "../groups/plan/McpQuestionService";
import { McpPlanService } from "../groups/plan/McpPlanService.ts";
import { McpExecuteService } from "../groups/execute/McpExecuteService.ts";
import { McpRemoteService } from "../groups/remote/McpRemoteService.ts";
import type { McpAgentHandlers } from "./types";
import type { AgentToolServerPort, AgentToolServerRegistration } from "../../../../core/application/ports/AgentToolServerPort";
import type { RegisteredMcpTool } from "./RegisteredMcpTool.ts";
import type { PluginMcpToolDefinition } from "../../../../shared/contracts/plugins";
import { McpPluginService, type PluginCatalogMcpPort } from "../groups/plugin/McpPluginService.ts";

interface Registration {
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  roomId: string;
  agentId: AgentId;
  tools: Map<string, RegisteredMcpTool>;
  enabledTools: string[];
  pluginTools: Map<string, { definition: PluginMcpToolDefinition; registered: RegisteredMcpTool }>;
  context: WorkspaceMcpContext;
}

export type { AgentToolServerRegistration as McpAgentRegistration } from "../../../../core/application/ports/AgentToolServerPort";

const MAX_REQUEST_BYTES = 16 * 1024 * 1024;

/**
 * Hosts the loopback-only MCP endpoint that gives each ACP session its tools:
 * collaboration and shared todo tools under one workspace MCP.
 */
export class McpServerService implements AgentToolServerPort {
  private httpServer: Server | null = null;
  private listening: Promise<void> | null = null;
  private port: number | null = null;
  private readonly registrations = new Map<string, Registration>();
  private readonly communication: McpCommunicationService;
  private readonly pluginCatalog: (context: WorkspaceMcpContext) => PluginCatalogMcpPort;

  constructor(
    handlers: McpAgentHandlers,
    private readonly questions: McpQuestionService,
    private readonly workspaceTools: McpWorkspaceService,
    private readonly invokePluginTool: (context: WorkspaceMcpContext, pluginId: string, toolId: string, input: unknown) => Promise<unknown> = async () => { throw new Error("Plugin MCP runtime is unavailable."); },
    pluginCatalog: (context: WorkspaceMcpContext) => PluginCatalogMcpPort = () => ({ list: () => { throw new Error("Plugin catalog is unavailable."); }, get: () => { throw new Error("Plugin catalog is unavailable."); }, create: () => { throw new Error("Plugin catalog is unavailable."); }, update: () => { throw new Error("Plugin catalog is unavailable."); }, setEnabled: () => { throw new Error("Plugin catalog is unavailable."); }, remove: () => { throw new Error("Plugin catalog is unavailable."); }, refresh: () => { throw new Error("Plugin catalog is unavailable."); } })
  ) {
    this.communication = new McpCommunicationService(handlers);
    this.pluginCatalog = pluginCatalog;
  }

  getStatus(): { running: boolean; endpoint: string | null; registrations: Array<{ roomId: string; agentId: AgentId }> } {
    return {
      running: this.port !== null,
      endpoint: this.port === null ? null : `http://127.0.0.1:${this.port}/mcp`,
      registrations: [...this.registrations.values()].map(({ roomId, agentId }) => ({ roomId, agentId }))
    };
  }

  async start(): Promise<string> {
    await this.ensureListening();
    return `http://127.0.0.1:${this.port}/mcp`;
  }

  async registerAgent(roomId: string, workspaceId: string, agentId: AgentId, enabledTools: readonly string[] = DEFAULT_MCP_TOOLS, language: AppLanguage = "en", pluginTools: readonly PluginMcpToolDefinition[] = []): Promise<AgentToolServerRegistration> {
    await this.ensureListening();
    const token = randomBytes(32).toString("hex");
    const server = new McpServer({ name: WORKSPACE_MCP_SERVER_ID, version: "1.0.0" });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      keepAliveMs: 0
    });

    const context: WorkspaceMcpContext = { roomId, workspaceId, agentId, language, registrationToken: token };
    const tools = new Map<string, RegisteredMcpTool>();
    const registeredPluginTools = new Map<string, { definition: PluginMcpToolDefinition; registered: RegisteredMcpTool }>();
    for (const [id, handle] of this.communication.registerTools(server, context, enabledTools, this.workspaceTools)) tools.set(id, handle);
    for (const [id, handle] of new McpPlanService(this.workspaceTools).registerTools(server, context)) tools.set(id, handle);
    for (const [id, handle] of new McpExecuteService(this.workspaceTools).registerTools(server, context)) tools.set(id, handle);
    for (const [id, handle] of new McpRemoteService(this.workspaceTools).registerTools(server, context)) tools.set(id, handle);
    tools.set("ask_user_question", this.questions.registerTool(server, roomId, agentId, enabledTools.includes("ask_user_question"), language, token));
    for (const [id, handle] of new McpPluginService(this.pluginCatalog(context)).registerTools(server)) tools.set(id, handle);
    const pluginWireNames = new Set<string>();
    for (const pluginTool of pluginTools) {
      const wireName = pluginMcpWireName(pluginTool.pluginId, pluginTool.id);
      if (pluginWireNames.has(wireName) || tools.has(wireName)) throw new Error(`Duplicate MCP tool name '${wireName}'.`);
      pluginWireNames.add(wireName);
      const registration = this.registerPluginTool(server, context, pluginTool, wireName);
      tools.set(wireName, registration);
      registeredPluginTools.set(wireName, { definition: pluginTool, registered: registration });
    }
    for (const [id, handle] of tools) if (!enabledTools.includes(id)) handle.disable();

    try {
      await server.connect(transport);
    } catch (error) {
      await server.close();
      throw error;
    }
    this.registrations.set(token, { server, transport, roomId, agentId, tools, enabledTools: [...enabledTools], pluginTools: registeredPluginTools, context });

    let disposed = false;
    return {
      mcpServers: [{
        name: WORKSPACE_MCP_SERVER_ID,
        type: "http",
        url: `http://127.0.0.1:${this.port}/mcp`,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }]
      }],
      updateTools: async (nextTools) => { this.updateTools(token, nextTools); },
      updatePluginTools: async (nextPluginTools) => { await this.updatePluginTools(token, nextPluginTools); },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.closeRegistration(token);
      }
    };
  }

  updateTools(token: string, enabledTools: readonly string[]): void {
    const registration = this.registrations.get(token);
    if (!registration) throw new Error("MCP session registration has expired.");
    const enabled = new Set(enabledTools);
    for (const [id, handle] of registration.tools) {
      if (enabled.has(id)) handle.enable();
      else handle.disable();
    }
    registration.enabledTools = [...enabled];
  }

  async updatePluginTools(token: string, pluginTools: readonly PluginMcpToolDefinition[]): Promise<void> {
    const registration = this.registrations.get(token);
    if (!registration) throw new Error("MCP session registration has expired.");
    const next = new Map(pluginTools.map((tool) => [pluginMcpWireName(tool.pluginId, tool.id), tool]));
    for (const [name, current] of registration.pluginTools) if (!next.has(name)) {
      current.registered.remove();
      registration.pluginTools.delete(name);
      registration.tools.delete(name);
    }
    for (const [name, definition] of next) {
      const current = registration.pluginTools.get(name);
      if (current && current.definition.name === definition.name && current.definition.description === definition.description && JSON.stringify(current.definition.inputSchema) === JSON.stringify(definition.inputSchema)) continue;
      current?.registered.remove();
      const registered = this.registerPluginTool(registration.server, registration.context, definition, name);
      registered.enable();
      registration.pluginTools.set(name, { definition, registered });
      registration.tools.set(name, registered);
    }
    const pluginNames = new Set(next.keys());
    registration.enabledTools = [...new Set([...registration.enabledTools.filter((name) => !name.startsWith("plugin_") || pluginNames.has(name)), ...pluginNames])];
    await registration.server.sendToolListChanged();
  }

  private registerPluginTool(server: McpServer, context: WorkspaceMcpContext, tool: PluginMcpToolDefinition, wireName = pluginMcpWireName(tool.pluginId, tool.id)): RegisteredMcpTool {
    return server.registerTool(wireName, { description: `[${tool.pluginId}] ${tool.description}`, inputSchema: jsonSchemaToZod(tool.inputSchema) }, async (input) => {
      const result = await this.invokePluginTool(context, tool.pluginId, tool.id, input);
      return { content: [{ type: "text", text: JSON.stringify(result ?? null) }], structuredContent: isRecord(result) ? result : { result } };
    });
  }

  dispose(): void {
    for (const token of this.registrations.keys()) this.closeRegistration(token);
    this.httpServer?.close();
    this.httpServer = null;
    this.port = null;
    this.listening = null;
  }

  private async ensureListening(): Promise<void> {
    if (this.port !== null) return;
    if (!this.listening) {
      this.httpServer = createServer((request, response) => {
        void this.handleRequest(request, response);
      });
      this.listening = new Promise<void>((resolve, reject) => {
        const server = this.httpServer!;
        const onError = (error: Error) => {
          server.off("listening", onListening);
          server.close();
          this.httpServer = null;
          this.port = null;
          this.listening = null;
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          const address = server.address();
          if (!address || typeof address === "string") {
            server.close();
            this.httpServer = null;
            this.port = null;
            this.listening = null;
            reject(new Error("Could not determine the local MCP server port."));
            return;
          }
          this.port = address.port;
          resolve();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(0, "127.0.0.1");
      });
    }
    await this.listening;
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if ((request.url ?? "").split("?", 1)[0] !== "/mcp") {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== "POST" && request.method !== "GET" && request.method !== "DELETE") {
      response.writeHead(405, { Allow: "GET, POST, DELETE" }).end();
      return;
    }
    const authorization = request.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const registration = this.registrations.get(token);
    if (!registration) {
      response.writeHead(401, { "WWW-Authenticate": "Bearer" }).end();
      return;
    }

    try {
      const body = request.method === "POST" ? await this.readBody(request) : undefined;
      const headers = new Headers();
      const forwardedHeaders = new Set([
        "accept",
        "content-type",
        "mcp-protocol-version",
        "mcp-session-id",
        "last-event-id"
      ]);
      for (const [name, value] of Object.entries(request.headers)) {
        if (value === undefined || !forwardedHeaders.has(name)) continue;
        headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      const webRequest = new Request(`http://127.0.0.1${request.url}`, {
        method: request.method,
        headers,
        ...(body === undefined ? {} : { body })
      });
      const webResponse = await registration.transport.handleRequest(webRequest);
      webResponse.headers.forEach((value, name) => response.setHeader(name, value));
      response.writeHead(webResponse.status);
      if (!webResponse.body) {
        response.end();
        return;
      }
      const bodyStream = Readable.fromWeb(webResponse.body as import("node:stream/web").ReadableStream);
      response.once("close", () => bodyStream.destroy());
      bodyStream
        .on("error", (error) => response.destroy(error))
        .pipe(response);
    } catch (error) {
      if (!response.headersSent) {
        const detail = error instanceof Error ? error.message : String(error);
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: detail }));
      } else {
        response.destroy(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private async readBody(request: IncomingMessage): Promise<string> {
    const contentLength = Number(request.headers["content-length"] ?? 0);
    if (contentLength > MAX_REQUEST_BYTES) throw new Error("MCP request body is too large.");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_REQUEST_BYTES) throw new Error("MCP request body is too large.");
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  private closeRegistration(token: string): void {
    const registration = this.registrations.get(token);
    if (!registration) return;
    this.registrations.delete(token);
    void registration.transport.close();
    void registration.server.close();
  }
}

export function pluginMcpWireName(pluginId: string, toolId: string): string {
  return `plugin_${pluginId.replaceAll("-", "_")}__${toolId.replaceAll("-", "_")}`;
}

export function jsonSchemaToZod(schema: Record<string, unknown>): z.ZodType {
  const type = schema.type;
  if (type === "object") {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    const required = new Set(Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === "string") : []);
    const shape: Record<string, z.ZodType> = {};
    for (const [key, value] of Object.entries(properties)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) throw new Error(`Invalid MCP tool schema property '${key}'.`);
      const parsed = jsonSchemaToZod(isRecord(value) ? value : {});
      shape[key] = required.has(key) ? parsed : parsed.optional();
    }
    return z.object(shape).strict();
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum.length <= 100 && schema.enum.every((item) => typeof item === "string")) return z.enum(schema.enum as [string, ...string[]]);
  if (type === "string") {
    let value = z.string();
    if (typeof schema.minLength === "number") value = value.min(schema.minLength);
    if (typeof schema.maxLength === "number") value = value.max(schema.maxLength);
    return value;
  }
  if (type === "integer" || type === "number") {
    let value = type === "integer" ? z.number().int() : z.number();
    if (typeof schema.minimum === "number") value = value.min(schema.minimum);
    if (typeof schema.maximum === "number") value = value.max(schema.maximum);
    return value;
  }
  if (type === "boolean") return z.boolean();
  if (type === "array") return z.array(jsonSchemaToZod(isRecord(schema.items) ? schema.items : {})).max(typeof schema.maxItems === "number" ? Math.max(0, Math.min(schema.maxItems, 10_000)) : 10_000);
  return z.unknown();
}

function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
