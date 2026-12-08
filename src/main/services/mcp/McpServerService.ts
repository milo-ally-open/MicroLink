import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { z } from "zod";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import { McpCommunicationService, DEFAULT_MCP_TOOLS } from "./McpCommunicationService";
import { McpWorkspaceService, WORKSPACE_MCP_SERVER_ID, type WorkspaceMcpContext } from "./McpWorkspaceService";
import type { McpQuestionService } from "./McpQuestionService";
import type { McpAgentHandlers } from "./types";
import type { AgentToolServerPort, AgentToolServerRegistration } from "../../../core/application/ports/AgentToolServerPort";
import type { RegisteredMcpTool } from "./RegisteredMcpTool.ts";

interface Registration {
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  roomId: string;
  agentId: AgentId;
  tools: Map<string, RegisteredMcpTool>;
  enabledTools: string[];
  kind: "workspace" | "search";
  setEnabledTools?: (tools: readonly string[]) => void;
}

export type { AgentToolServerRegistration as McpAgentRegistration } from "../../../core/application/ports/AgentToolServerPort";

const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const SEARCH_SERVER_ID = "microlink_search";
const SEARCH_TOOL_ID = "search";

interface SearchToolArguments {
  query?: string;
  tool_name?: string;
  arguments?: Record<string, unknown>;
}

type SearchableTool = RegisteredMcpTool & {
  description?: string;
  inputSchema?: { parse?: (input: unknown) => unknown };
  handler?: (input: unknown, extra?: unknown) => Promise<unknown> | unknown;
};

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

  constructor(handlers: McpAgentHandlers, private readonly questions: McpQuestionService, private readonly workspaceTools: McpWorkspaceService) {
    this.communication = new McpCommunicationService(handlers);
  }

  getStatus(): { running: boolean; endpoint: string | null; registrations: Array<{ roomId: string; agentId: AgentId }> } {
    return {
      running: this.port !== null,
      endpoint: this.port === null ? null : `http://127.0.0.1:${this.port}/mcp`,
      registrations: [...this.registrations.values()].filter(({ kind }) => kind === "workspace").map(({ roomId, agentId }) => ({ roomId, agentId }))
    };
  }

  async start(): Promise<string> {
    await this.ensureListening();
    return `http://127.0.0.1:${this.port}/mcp`;
  }

  async registerAgent(roomId: string, workspaceId: string, agentId: AgentId, enabledTools: readonly string[] = DEFAULT_MCP_TOOLS, language: AppLanguage = "en"): Promise<AgentToolServerRegistration> {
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
    for (const [id, handle] of this.communication.registerTools(server, context, enabledTools, this.workspaceTools)) tools.set(id, handle);
    for (const [id, handle] of this.workspaceTools.registerTools(server, context, enabledTools)) tools.set(id, handle);
    tools.set("ask_user_question", this.questions.registerTool(server, roomId, agentId, enabledTools.includes("ask_user_question"), language, token));
    for (const [id, handle] of tools) if (!enabledTools.includes(id)) handle.disable();

    const searchToken = randomBytes(32).toString("hex");
    const searchServer = new McpServer({ name: SEARCH_SERVER_ID, version: "1.0.0" });
    const searchTransport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      keepAliveMs: 0
    });
    let currentEnabledTools = new Set(enabledTools);
    searchServer.registerTool(SEARCH_TOOL_ID, {
      description: "Search the MicroLink Workspace MCP tools currently enabled for this Agent's selected Skill, then invoke one by its exact tool name. First provide query to discover matching tools; then provide tool_name and arguments to run the selected tool. This stays available when the Harness has cached an older tools/list.",
      inputSchema: {
        query: z.string().trim().max(160).optional().describe("Search words to find an enabled MicroLink tool by name or description."),
        tool_name: z.string().trim().min(1).max(120).optional().describe("Exact name of a tool returned by a previous search call; provide this and arguments to invoke it."),
        arguments: z.record(z.string(), z.unknown()).optional().describe("Arguments for tool_name, following the input schema returned by search.")
      }
    }, async (input) => this.searchTools(input as SearchToolArguments, tools, currentEnabledTools));

    try {
      await server.connect(transport);
      await searchServer.connect(searchTransport);
    } catch (error) {
      await transport.close().catch(() => undefined);
      await searchTransport.close().catch(() => undefined);
      await server.close();
      await searchServer.close();
      throw error;
    }
    this.registrations.set(token, { server, transport, roomId, agentId, tools, enabledTools: [...enabledTools], kind: "workspace" });
    this.registrations.set(searchToken, {
      server: searchServer, transport: searchTransport, roomId, agentId,
      tools: new Map(), enabledTools: [], kind: "search",
      setEnabledTools: (nextTools) => { currentEnabledTools = new Set(nextTools); }
    });

    let disposed = false;
    return {
      mcpServers: [{
        name: WORKSPACE_MCP_SERVER_ID,
        type: "http",
        url: `http://127.0.0.1:${this.port}/mcp`,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }]
      }, {
        name: SEARCH_SERVER_ID,
        type: "http",
        url: `http://127.0.0.1:${this.port}/mcp`,
        headers: [{ name: "Authorization", value: `Bearer ${searchToken}` }]
      }],
      updateTools: async (nextTools) => { this.updateTools(token, nextTools); },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.closeRegistration(token);
        this.closeRegistration(searchToken);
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
    const searchRegistration = [...this.registrations.values()].find((item) => item.kind === "search" && item.roomId === registration.roomId && item.agentId === registration.agentId);
    searchRegistration?.setEnabledTools?.([...enabled]);
  }

  private async searchTools(input: SearchToolArguments, tools: Map<string, RegisteredMcpTool>, enabledTools: Set<string>): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
    const available = [...enabledTools].flatMap((name) => {
      const tool = tools.get(name) as SearchableTool | undefined;
      return tool ? [{ name, tool }] : [];
    });

    if (input.tool_name) {
      const target = available.find(({ name }) => name === input.tool_name);
      if (!target || !target.tool.handler) {
        return { isError: true, content: [{ type: "text", text: `Tool "${input.tool_name}" is not enabled for this Agent. Select its MicroLink Skill first, then search again.` }] };
      }
      try {
        const parsed = target.tool.inputSchema?.parse ? target.tool.inputSchema.parse(input.arguments ?? {}) : input.arguments ?? {};
        const result = await target.tool.handler(parsed);
        return result && typeof result === "object" && Array.isArray((result as { content?: unknown }).content)
          ? result as { content: Array<{ type: "text"; text: string }>; isError?: boolean }
          : { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }] };
      }
    }

    const query = (input.query ?? "").toLocaleLowerCase().trim();
    const terms = query.split(/\s+/).filter(Boolean);
    const matches = available.filter(({ name, tool }) => {
      const searchable = `${name} ${tool.description ?? ""}`.toLocaleLowerCase();
      return terms.every((term) => searchable.includes(term));
    }).slice(0, 20).map(({ name, tool }) => {
      const schema = tool.inputSchema as { parse?: unknown } | undefined;
      let inputSchema: unknown;
      if (schema && typeof schema === "object") {
        try { inputSchema = z.toJSONSchema(schema as never); } catch { inputSchema = undefined; }
      }
      return { name, description: tool.description ?? "", ...(inputSchema ? { input_schema: inputSchema } : {}) };
    });
    const result = {
      tools: matches,
      count: matches.length,
      ...(matches.length ? { next_step: "Call this same Search MCP tool again with tool_name set to the exact returned name and arguments set to the tool input." } : { message: query ? "No enabled MicroLink tools matched. Check the selected Skill and search terms." : "No MicroLink Workspace MCP tools are enabled for this Agent's current Skill." })
    };
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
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
