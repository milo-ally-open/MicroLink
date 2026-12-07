import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { AgentId, AgentPermissionProfile } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import type { WorkspaceTodoStatus } from "../../../shared/contracts/workspace";
import type { AgentChatMember } from "../../../core/application/ports/AgentChatMember";
import { WORKSPACE_MCP_TOOLS, workspaceMcpPresentationForTool } from "../../../shared/workspaceMcpTools.ts";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import type { WorkspaceTodoApplicationService } from "../../../core/application/workspace/WorkspaceTodoApplicationService";
import { WorkspaceTodoError } from "../../../core/domain/workspace/WorkspaceTodo.ts";
import type { ApplicationEventPublisher } from "../../../core/application/events/ApplicationEventBus";
import type { McpAuditPort } from "../../../core/application/ports/McpAuditPort";
import { AgentCollaborationError } from "../../../core/application/communication/AgentCollaborationApplicationService.ts";
import { isRemoteWorkspacePathReadOnly } from "../../../shared/workspaceRemotePermission.ts";

export interface McpApplicationRegistration {
  roomId: string;
  workspaceId: string;
  agentId: AgentId;
  language: AppLanguage;
  enabledTools: readonly string[];
}

export interface McpApplicationHandlers {
  listAgents(roomId: string, sourceAgentId: AgentId): AgentChatMember[];
  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): Promise<{ messageId: string }>;
  askUserQuestion(input: { roomId: string; agentId: AgentId; question: string; options: Array<{ label: string; description?: string }>; allowCustom: boolean }): Promise<string | null>;
}

export interface RemoteControlHandlers {
  listDirectory(workspaceId: string, connectionId: string, remotePath: string): Promise<unknown[]>;
  readFile(workspaceId: string, connectionId: string, remotePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeFile(workspaceId: string, connectionId: string, remotePath: string, content: string): Promise<{ modifiedAt: number; revision: string }>;
  executeCommand(workspaceId: string, connectionId: string, cwd: string, command: string): Promise<{ exitCode: number | null; stdout: string; stderr: string; outputTruncated: boolean }>;
  assertPathLinked(workspaceId: string, connectionId: string, remotePath: string): void;
  getPermissionProfile(agentId: AgentId): (AgentPermissionProfile & { harnessProfile: string }) | null;
  approveCommand(input: { roomId: string; agentId: AgentId; language: AppLanguage; connectionId: string; cwd: string; command: string }): Promise<boolean>;
}

interface Invocation {
  registrationToken: string;
  toolId: string;
  input: unknown;
}

const API_PATH = "/internal/v1/mcp/invoke";
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const todoIdSchema = z.string().min(1).max(80);
const todoTitleSchema = z.string().trim().min(1).max(200);
const todoDescriptionSchema = z.string().max(5000);
const toolSchemas: Record<string, z.ZodTypeAny> = {
  list_agents: z.object({}),
  send_message: z.object({ target_agent_id: z.string().min(1).max(80), message: z.string().trim().min(1).max(20_000) }),
  workspace_todo_create: z.object({ title: todoTitleSchema, description: todoDescriptionSchema.optional() }),
  workspace_todo_list: z.object({ query: z.string().trim().max(200).optional(), status: z.enum(["open", "in_progress", "done"]).optional(), limit: z.number().int().min(1).max(100).default(50) }),
  workspace_todo_get: z.object({ todo_id: todoIdSchema }),
  workspace_todo_update: z.object({ todo_id: todoIdSchema, title: todoTitleSchema.optional(), description: todoDescriptionSchema.optional(), status: z.enum(["open", "in_progress", "done"]).optional() }).refine((value) => value.title !== undefined || value.description !== undefined || value.status !== undefined, "Provide a workspace todo field to update."),
  workspace_todo_complete: z.object({ todo_id: todoIdSchema }),
  workspace_todo_reopen: z.object({ todo_id: todoIdSchema }),
  workspace_todo_delete: z.object({ todo_id: todoIdSchema }),
  ask_user_question: z.object({ question: z.string().trim().min(1).max(2000), options: z.array(z.object({ label: z.string().trim().min(1).max(200), description: z.string().trim().max(500).optional() })).max(8).optional(), allow_custom: z.boolean().optional() }),
  workspace_remote_list_directory: z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096) }),
  workspace_remote_read_file: z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096) }),
  workspace_remote_write_file: z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096), content: z.string().max(5 * 1024 * 1024) }),
  workspace_remote_exec: z.object({ connection_id: z.string().min(1).max(80), cwd: z.string().min(1).max(4096), command: z.string().trim().min(1).max(12_000) })
};

/** Authenticated loopback API used by the isolated MCP Host to reach application capabilities. */
export class McpApplicationApiService {
  private readonly server: Server;
  private readonly token = randomBytes(32).toString("hex");
  private readonly registrations = new Map<string, McpApplicationRegistration>();
  private port: number | null = null;
  private listening: Promise<void> | null = null;
  private disposed = false;
  private disposePromise: Promise<void> | null = null;

  private readonly todos: WorkspaceTodoApplicationService;
  private readonly handlers: McpApplicationHandlers;
  private readonly events: ApplicationEventPublisher;
  private readonly audit: McpAuditPort;
  private readonly remote: RemoteControlHandlers | null;

  constructor(todos: WorkspaceTodoApplicationService, handlers: McpApplicationHandlers, events: ApplicationEventPublisher, audit?: McpAuditPort, remote?: RemoteControlHandlers) {
    this.todos = todos;
    this.handlers = handlers;
    this.events = events;
    this.audit = audit ?? { write: async () => undefined };
    this.remote = remote ?? null;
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

  register(token: string, context: McpApplicationRegistration): void {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Invalid MCP registration token.");
    this.registrations.set(token, { ...context, enabledTools: [...context.enabledTools] });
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
      if (!WORKSPACE_MCP_TOOLS.includes(body.toolId as (typeof WORKSPACE_MCP_TOOLS)[number])) throw new ApiError("UNKNOWN_TOOL", "Unknown MicroLink MCP tool.");
      if (!context.enabledTools.includes(body.toolId)) throw new ApiError("TOOL_NOT_ENABLED", "This tool is not enabled for the registered Agent.");
      const schema = toolSchemas[body.toolId];
      const parsed = schema.safeParse(body.input ?? {});
      if (!parsed.success) throw new ApiError("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid MCP tool input.");
      if (body.toolId === "ask_user_question") {
        const answer = await this.askQuestion(context, parsed.data as { question: string; options?: Array<{ label: string; description?: string }>; allow_custom?: boolean });
        auditOutcome = "succeeded";
        sendJson(response, 200, { ok: true, result: { text: answer ?? getAgentPromptMessages(context.language).tools.questionSkipped } });
        return;
      }
      const result = await this.runTool(context, body.toolId, parsed.data as Record<string, unknown>);
      auditOutcome = "succeeded";
      sendJson(response, 200, { ok: true, result });
    } catch (error) {
      const apiError = error instanceof ApiError ? error
        : error instanceof AgentCollaborationError ? new ApiError(error.code, error.message)
        : error instanceof WorkspaceTodoError ? new ApiError(error.code, error.message)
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

  private async runTool(context: McpApplicationRegistration, toolId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const operationId = randomBytes(16).toString("hex");
    const startedAt = Date.now();
    const base = { operationId, workspaceId: context.workspaceId, roomId: context.roomId, agentId: context.agentId, toolId, presentation: workspaceMcpPresentationForTool(toolId as (typeof WORKSPACE_MCP_TOOLS)[number]), inputSummary: summarizeInput(input), startedAt };
    this.events.publish({ type: "WorkspaceMcpOperation", ...base, status: "running", updatedAt: startedAt });
    try {
      const result = await this.executeTool(context, toolId, input);
      const prompts = getAgentPromptMessages(context.language).tools;
      const resultSummary = summaryFor(toolId, result, prompts);
      this.events.publish({ type: "WorkspaceMcpOperation", ...base, status: "succeeded", resultSummary, result: boundedResult(result), updatedAt: Date.now() });
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.events.publish({ type: "WorkspaceMcpOperation", ...base, status: "failed", error: message.slice(0, 1500), updatedAt: Date.now() });
      throw error;
    }
  }

  private async executeTool(context: McpApplicationRegistration, toolId: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const actorId = context.agentId;
    switch (toolId) {
      case "list_agents": return { agents: this.handlers.listAgents(context.roomId, actorId) };
      case "send_message": {
        const targetAgentId = input.target_agent_id as AgentId;
        const message = input.message as string;
        const queued = await this.handlers.sendMessage(context.roomId, actorId, targetAgentId, message);
        return { ...queued, status: "queued", senderAgentId: actorId, targetAgentId, message };
      }
      case "workspace_todo_create": return { todo: this.todos.create({ workspaceId: context.workspaceId, title: input.title as string, description: (input.description as string | undefined) ?? "", actorId }) };
      case "workspace_todo_list": {
        const values = this.todos.list(context.workspaceId, (input.query as string | undefined) ?? "").filter((todo) => !input.status || todo.status === input.status).slice(0, input.limit as number);
        return { todos: values, count: values.length, workspaceId: context.workspaceId };
      }
      case "workspace_todo_get": return { todo: this.todos.get(context.workspaceId, input.todo_id as string) };
      case "workspace_todo_update": return { todo: this.todos.update({ workspaceId: context.workspaceId, todoId: input.todo_id as string, actorId, title: input.title as string | undefined, description: input.description as string | undefined, status: input.status as WorkspaceTodoStatus | undefined }) };
      case "workspace_todo_complete": return { todo: this.todos.complete(context.workspaceId, input.todo_id as string, actorId) };
      case "workspace_todo_reopen": return { todo: this.todos.reopen(context.workspaceId, input.todo_id as string, actorId) };
      case "workspace_todo_delete": return { deletedTodo: this.todos.delete(context.workspaceId, input.todo_id as string, actorId) };
      case "workspace_remote_list_directory": return { entries: await this.requireRemote().listDirectory(context.workspaceId, input.connection_id as string, input.path as string) };
      case "workspace_remote_read_file": return await this.requireRemote().readFile(context.workspaceId, input.connection_id as string, input.path as string);
      case "workspace_remote_write_file": {
        const remote = this.requireRemote();
        const profile = remote.getPermissionProfile(actorId);
        if (!profile) throw new ApiError("PERMISSION_DENIED", "The registered Agent is no longer available.");
        if (profile.mode === "read-only") throw new ApiError("PERMISSION_DENIED", "Remote file writes are disabled by this Agent's read-only permission mode.");
        if (isRemoteWorkspacePathReadOnly(profile.readOnlyFolders, input.connection_id as string, input.path as string)) {
          throw new ApiError("PERMISSION_DENIED", "This remote folder is marked read-only for this Agent.");
        }
        return await this.requireRemote().writeFile(context.workspaceId, input.connection_id as string, input.path as string, input.content as string);
      }
      case "workspace_remote_exec": {
        const remote = this.requireRemote();
        remote.assertPathLinked(context.workspaceId, input.connection_id as string, input.cwd as string);
        const profile = remote.getPermissionProfile(actorId);
        if (!profile) throw new ApiError("PERMISSION_DENIED", "The registered Agent is no longer available.");
        if (profile.mode === "read-only") throw new ApiError("PERMISSION_DENIED", "Remote commands are disabled by this Agent's read-only permission mode.");
        const fullAccess = profile.mode === "danger-full-access" || (profile.harnessProfile === "codex" && profile.codexMode === "full");
        const approval = fullAccess || await remote.approveCommand({ roomId: context.roomId, agentId: actorId, language: context.language, connectionId: input.connection_id as string, cwd: input.cwd as string, command: input.command as string });
        if (!approval) throw new ApiError("PERMISSION_DENIED", "The remote command was not approved.");
        return await remote.executeCommand(context.workspaceId, input.connection_id as string, input.cwd as string, input.command as string);
      }
      default: throw new ApiError("UNKNOWN_TOOL", "Unknown MicroLink MCP tool.");
    }
  }

  private requireRemote(): RemoteControlHandlers {
    if (!this.remote) throw new ApiError("REMOTE_UNAVAILABLE", "Remote workspace control is unavailable.");
    return this.remote;
  }

  private async askQuestion(context: McpApplicationRegistration, input: { question: string; options?: Array<{ label: string; description?: string }>; allow_custom?: boolean }): Promise<string | null> {
    return this.handlers.askUserQuestion({ roomId: context.roomId, agentId: context.agentId, question: input.question, options: input.options ?? [], allowCustom: input.allow_custom !== false });
  }

  private authorized(value: string | undefined): boolean {
    const supplied = value?.startsWith("Bearer ") ? Buffer.from(value.slice(7)) : Buffer.alloc(0);
    const expected = Buffer.from(this.token);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
}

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

function summarizeInput(input: Record<string, unknown>): string {
  let serialized: string;
  try { serialized = JSON.stringify(input); } catch { serialized = "{}"; }
  return serialized.length <= 600 ? serialized : `${serialized.slice(0, 600)}…`;
}

function boundedResult<T extends Record<string, unknown>>(result: T): Record<string, unknown> {
  const bounded = { ...result };
  try { if (JSON.stringify(bounded).length > 18_000) return { summary: "Result omitted from chat event because it exceeded the display size limit." }; }
  catch { return { summary: "Result could not be serialized for display." }; }
  return bounded;
}

function summaryFor(toolId: string, result: Record<string, unknown>, prompts: ReturnType<typeof getAgentPromptMessages>["tools"]): string {
  if (toolId === "list_agents") return formatAgentPrompt(prompts.agentsInChat, { count: (result.agents as unknown[] | undefined)?.length ?? 0 });
  const todo = (result.todo ?? result.deletedTodo) as { title?: string } | undefined;
  if (toolId === "workspace_todo_create" && todo) return formatAgentPrompt(prompts.taskCreated, { title: todo.title ?? "" });
  if (toolId === "workspace_todo_list") return formatAgentPrompt(prompts.workspaceTasks, { count: Number(result.count ?? 0) });
  if (toolId === "workspace_todo_get" && todo) return formatAgentPrompt(prompts.taskRead, { title: todo.title ?? "" });
  if (toolId === "workspace_todo_update" && todo) return formatAgentPrompt(prompts.taskUpdated, { title: todo.title ?? "" });
  if (toolId === "workspace_todo_complete" && todo) return formatAgentPrompt(prompts.taskCompleted, { title: todo.title ?? "" });
  if (toolId === "workspace_todo_reopen" && todo) return formatAgentPrompt(prompts.taskReopened, { title: todo.title ?? "" });
  if (toolId === "workspace_todo_delete" && todo) return formatAgentPrompt(prompts.taskDeleted, { title: todo.title ?? "" });
  return prompts.messagePosted;
}
