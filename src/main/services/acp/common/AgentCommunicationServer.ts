import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AgentId } from "../../../../shared/types";

export interface CommunicationAgent {
  id: AgentId;
  name: string;
  status: string;
}

export interface AgentCommunicationHandlers {
  listAgents(roomId: string, sourceAgentId: AgentId): CommunicationAgent[];
  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): Promise<{ messageId: string }>;
  askQuestion(
    roomId: string,
    sourceAgentId: AgentId,
    input: { question: string; options: Array<{ label: string; description?: string }>; allowCustom: boolean }
  ): Promise<string | null>;
}

interface Registration {
  server: McpServer;
  transport: WebStandardStreamableHTTPServerTransport;
  roomId: string;
  agentId: AgentId;
}

export interface AgentCommunicationRegistration {
  mcpServers: Array<{
    name: string;
    type: "http";
    url: string;
    headers: Array<{ name: string; value: string }>;
  }>;
  dispose(): void;
}

const MAX_REQUEST_BYTES = 1024 * 1024;

/** Hosts a loopback-only, per-ACP-session MCP endpoint for agent collaboration. */
export class AgentCommunicationServer {
  private httpServer: Server | null = null;
  private listening: Promise<void> | null = null;
  private port: number | null = null;
  private readonly registrations = new Map<string, Registration>();

  constructor(private readonly handlers: AgentCommunicationHandlers) {}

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

  async registerAgent(roomId: string, agentId: AgentId, enabledTools: readonly string[] = ["list_agents", "send_message", "ask_user_question"]): Promise<AgentCommunicationRegistration> {
    if (!enabledTools.length) return { mcpServers: [], dispose: () => undefined };
    await this.ensureListening();
    const token = randomBytes(32).toString("hex");
    const server = new McpServer({ name: "microlink-agent-communication", version: "1.0.0" });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableJsonResponse: true,
      keepAliveMs: 0
    });

    if (enabledTools.includes("list_agents")) server.registerTool("list_agents", {
      description: "列出当前MicroLink会话中已配置的其他 Agent，以及它们的连接状态。离线 Agent 也可以按需启动。",
      inputSchema: z.object({})
    }, async () => ({
      content: [{ type: "text" as const, text: JSON.stringify(this.handlers.listAgents(roomId, agentId)) }]
    }));

    if (enabledTools.includes("send_message")) server.registerTool("send_message", {
      description: "向当前MicroLink会话中的另一位已配置 Agent 发送协作消息。对方离线时会按需启动，忙碌时消息会排队；对方的回复会进入共享聊天记录。协作转发最多四跳，请避免循环转发。",
      inputSchema: {
        target_agent_id: z.string().min(1).max(80),
        message: z.string().trim().min(1).max(20_000)
      }
    }, async ({ target_agent_id, message }) => {
      try {
        const result = await this.handlers.sendMessage(roomId, agentId, target_agent_id, message);
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ ...result, status: "queued", note: "消息已加入目标 Agent 会话；其回复将显示在共享聊天记录中。" }) }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }]
        };
      }
    });

    if (enabledTools.includes("ask_user_question")) server.registerTool("ask_user_question", {
      description: "向当前用户提问并等待回答。需要用户做选择或补充信息时使用；用户回答后工具才返回，因此可以停下来等待，不会让用户错过问题。options 提供选项；allow_custom 为 true 时用户也可以自己输入。",
      inputSchema: {
        question: z.string().trim().min(1).max(2000),
        options: z.array(z.object({
          label: z.string().trim().min(1).max(200),
          description: z.string().trim().max(500).optional()
        })).max(8).optional(),
        allow_custom: z.boolean().optional()
      }
    }, async ({ question, options, allow_custom }) => {
      try {
        const answer = await this.handlers.askQuestion(roomId, agentId, {
          question,
          options: options ?? [],
          allowCustom: allow_custom !== false
        });
        return {
          content: [{ type: "text" as const, text: answer === null ? "用户跳过了这个问题。" : answer }]
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }]
        };
      }
    });

    try {
      await server.connect(transport);
    } catch (error) {
      await server.close();
      throw error;
    }
    this.registrations.set(token, { server, transport, roomId, agentId });

    let disposed = false;
    return {
      mcpServers: [{
        name: "microlink_agent_communication",
        type: "http",
        url: `http://127.0.0.1:${this.port}/mcp`,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }]
      }],
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.closeRegistration(token);
      }
    };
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
            reject(new Error("无法获取本地 MCP 服务端口。"));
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
    if (contentLength > MAX_REQUEST_BYTES) throw new Error("MCP 请求体过大。");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > MAX_REQUEST_BYTES) throw new Error("MCP 请求体过大。");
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
