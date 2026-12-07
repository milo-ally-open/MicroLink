import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { AcpEvent } from "../../../shared/contracts/events";
import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import { WORKSPACE_MCP_TOOLS } from "../../../shared/workspaceMcpTools.ts";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import type { WorkspaceTodoToolPort } from "../../../core/application/workspace/WorkspaceTodoApplicationService";
import { workspaceMcpPresentationForTool } from "../../../shared/workspaceMcpTools.ts";

export { WORKSPACE_MCP_TOOLS };
export const WORKSPACE_MCP_SERVER_ID = "microlink_workspace";

export interface WorkspaceMcpContext {
  workspaceId: string;
  roomId: string;
  agentId: AgentId;
  language?: AppLanguage;
  registrationToken?: string;
}

export interface WorkspaceRemoteControlToolPort {
  listDirectory(connectionId: string, remotePath: string): Promise<Record<string, unknown>[]>;
  readFile(connectionId: string, remotePath: string): Promise<Record<string, unknown>>;
  writeFile(connectionId: string, remotePath: string, content: string): Promise<Record<string, unknown>>;
  executeCommand(connectionId: string, cwd: string, command: string): Promise<Record<string, unknown>>;
}

/** Creates an operation record before running a tool and updates that same ID on completion. */
export class McpWorkspaceService {
  private readonly todos: WorkspaceTodoToolPort | ((context: WorkspaceMcpContext) => WorkspaceTodoToolPort);
  private readonly emit: (event: AcpEvent) => void | Promise<void>;
  private readonly remoteControl?: (context: WorkspaceMcpContext) => WorkspaceRemoteControlToolPort;

  constructor(todos: WorkspaceTodoToolPort | ((context: WorkspaceMcpContext) => WorkspaceTodoToolPort), emit: (event: AcpEvent) => void | Promise<void>, remoteControl?: (context: WorkspaceMcpContext) => WorkspaceRemoteControlToolPort) {
    this.todos = todos;
    this.emit = emit;
    this.remoteControl = remoteControl;
  }

  async run<T extends Record<string, unknown>>(
    context: WorkspaceMcpContext,
    toolId: string,
    input: unknown,
    action: () => Promise<T> | T,
    summarize: (result: T) => string
  ): Promise<T> {
    const operationId = randomUUID();
    const startedAt = Date.now();
    const inputSummary = inputSummaryFor(input);
    const base = { type: "workspace_mcp_operation" as const, presentation: workspaceMcpPresentationForTool(toolId), operationId, workspaceId: context.workspaceId, roomId: context.roomId, agentId: context.agentId, toolId, inputSummary, startedAt };
    await this.emit({ ...base, status: "running", updatedAt: startedAt });
    try {
      const result = await action();
      const updatedAt = Date.now();
      await this.emit({ ...base, status: "succeeded", resultSummary: summarize(result), result: eventResult(result), updatedAt });
      return result;
    } catch (error) {
      const updatedAt = Date.now();
      const message = error instanceof Error ? error.message : String(error);
      await this.emit({ ...base, status: "failed", error: message.slice(0, 1500), updatedAt });
      throw error;
    }
  }

  registerTools(server: McpServer, context: WorkspaceMcpContext, enabledTools: readonly string[]): void {
    const todos = typeof this.todos === "function" ? this.todos(context) : this.todos;
    const prompts = getAgentPromptMessages(context.language).tools;
    const register = <T extends Record<string, unknown>>(
      toolId: string,
      inputSchema: z.ZodTypeAny,
      description: string,
      action: (input: any) => Promise<T> | T,
      summarize: (result: T) => string
    ) => {
      if (!enabledTools.includes(toolId)) return;
      server.registerTool(toolId, { description, inputSchema }, async (input) => {
        try {
          const result = await this.run(context, toolId, input, () => action(input), summarize);
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
        }
      });
    };

    register("workspace_todo_create", z.object({ title: z.string().trim().min(1).max(200), description: z.string().max(5000).optional() }),
      prompts.todoCreate, async ({ title, description }) => ({ todo: await todos.create({ workspaceId: context.workspaceId, title, description: description ?? "", actorId: context.agentId }) }),
      (result) => formatAgentPrompt(prompts.taskCreated, { title: result.todo.title }));

    register("workspace_todo_list", z.object({ query: z.string().trim().max(200).optional(), status: z.enum(["open", "in_progress", "done"]).optional(), limit: z.number().int().min(1).max(100).default(50) }),
      prompts.todoList, async ({ query, status, limit }) => {
        const items = (await todos.list(context.workspaceId, query ?? "")).filter((todo) => !status || todo.status === status).slice(0, limit);
        return { todos: items, count: items.length, workspaceId: context.workspaceId };
      }, (result) => formatAgentPrompt(prompts.workspaceTasks, { count: result.count }));

    register("workspace_todo_get", z.object({ todo_id: z.string().min(1).max(80) }), prompts.todoGet, async ({ todo_id }) => ({
      todo: await todos.get(context.workspaceId, todo_id)
    }), (result) => formatAgentPrompt(prompts.taskRead, { title: result.todo.title }));

    register("workspace_todo_update", z.object({ todo_id: z.string().min(1).max(80), title: z.string().trim().min(1).max(200).optional(), description: z.string().max(5000).optional(), status: z.enum(["open", "in_progress", "done"]).optional() })
      .refine((input) => input.title !== undefined || input.description !== undefined || input.status !== undefined, prompts.todoUpdateNeedsField),
      prompts.todoUpdate, async ({ todo_id, title, description, status }) => ({ todo: await todos.update({ workspaceId: context.workspaceId, todoId: todo_id, actorId: context.agentId, title, description, status }) }),
      (result) => formatAgentPrompt(prompts.taskUpdated, { title: result.todo.title }));

    for (const [toolId, status, description, summary] of [
      ["workspace_todo_complete", "done", prompts.todoComplete, prompts.taskCompleted],
      ["workspace_todo_reopen", "open", prompts.todoReopen, prompts.taskReopened]
    ] as const) {
      register(toolId, z.object({ todo_id: z.string().min(1).max(80) }), description, async ({ todo_id }) => ({
      todo: status === "done"
        ? await todos.complete(context.workspaceId, todo_id, context.agentId)
        : await todos.reopen(context.workspaceId, todo_id, context.agentId)
      }), (result) => formatAgentPrompt(summary, { title: result.todo.title }));
    }

    register("workspace_todo_delete", z.object({ todo_id: z.string().min(1).max(80) }), prompts.todoDelete, async ({ todo_id }) => ({
      deletedTodo: await todos.delete(context.workspaceId, todo_id, context.agentId)
    }), (result) => formatAgentPrompt(prompts.taskDeleted, { title: result.deletedTodo.title }));

    const remote = this.remoteControl?.(context);
    const requireRemote = () => {
      if (!remote) throw new Error("Remote workspace control is unavailable.");
      return remote;
    };
    register("workspace_remote_list_directory", z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096) }), prompts.remoteListDirectory,
      async ({ connection_id, path }) => ({ entries: await requireRemote().listDirectory(connection_id, path) }), (result) => `${(result.entries as unknown[]).length} remote entries`);
    register("workspace_remote_read_file", z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096) }), prompts.remoteReadFile,
      async ({ connection_id, path }) => await requireRemote().readFile(connection_id, path), () => "Remote file read");
    register("workspace_remote_write_file", z.object({ connection_id: z.string().min(1).max(80), path: z.string().min(1).max(4096), content: z.string().max(5 * 1024 * 1024) }), prompts.remoteWriteFile,
      async ({ connection_id, path, content }) => await requireRemote().writeFile(connection_id, path, content), () => "Remote file written");
    register("workspace_remote_exec", z.object({ connection_id: z.string().min(1).max(80), cwd: z.string().min(1).max(4096), command: z.string().trim().min(1).max(12_000) }), prompts.remoteExec,
      async ({ connection_id, cwd, command }) => await requireRemote().executeCommand(connection_id, cwd, command), (result) => `Remote command exited with code ${String(result.exitCode ?? "unknown")}`);
  }
}

function inputSummaryFor(input: unknown): string {
  let serialized: string;
  try { serialized = JSON.stringify(input ?? {}); } catch { serialized = "{}"; }
  return serialized.length <= 600 ? serialized : `${serialized.slice(0, 600)}…`;
}

function eventResult<T extends Record<string, unknown>>(result: T): Record<string, unknown> {
  const bounded: Record<string, unknown> = { ...result };
  if (typeof bounded.content === "string" && bounded.content.length > 1600) {
    bounded.content = `${bounded.content.slice(0, 1600)}\n…`;
    bounded.contentTruncated = true;
  }
  if (Array.isArray(bounded.entries) && bounded.entries.length > 50) {
    bounded.entries = bounded.entries.slice(0, 50);
    bounded.entriesTruncated = true;
  }
  try {
    if (JSON.stringify(bounded).length > 18_000) return { summary: "Result omitted from chat event because it exceeded the display size limit." };
  } catch {
    return { summary: "Result could not be serialized for display." };
  }
  return bounded;
}
