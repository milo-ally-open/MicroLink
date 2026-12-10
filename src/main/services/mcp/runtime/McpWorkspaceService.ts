import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CoreEvent } from "../../../../shared/contracts/events";
import type { AgentId } from "../../../../shared/contracts/agent";
import type { AppLanguage } from "../../../../shared/contracts/application";
import { WORKSPACE_MCP_TOOLS } from "../../../../shared/workspaceMcpTools.ts";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../../shared/agentPromptI18n.ts";
import type { WorkspaceTodoToolPort } from "../../../../core/application/ports/WorkspaceTodoToolPort";
import type { RegisteredMcpTool } from "./RegisteredMcpTool.ts";
import { workspaceMcpInputSchemas } from "./McpToolSchemas.ts";

export { WORKSPACE_MCP_TOOLS };
export const WORKSPACE_MCP_SERVER_ID = "vibestudio_workspace";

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
  private readonly emit: (event: CoreEvent) => void | Promise<void>;
  private readonly remoteControl?: (context: WorkspaceMcpContext) => WorkspaceRemoteControlToolPort;

  constructor(todos: WorkspaceTodoToolPort | ((context: WorkspaceMcpContext) => WorkspaceTodoToolPort), emit: (event: CoreEvent) => void | Promise<void>, remoteControl?: (context: WorkspaceMcpContext) => WorkspaceRemoteControlToolPort) {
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
    const base = { type: "workspace_mcp_operation" as const, operationId, workspaceId: context.workspaceId, roomId: context.roomId, agentId: context.agentId, toolId, inputSummary, startedAt };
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

  registerTools(server: McpServer, context: WorkspaceMcpContext, _enabledTools: readonly string[], toolIds: readonly string[] = WORKSPACE_MCP_TOOLS.filter((id) => !id.startsWith("vibestudio_plugin_"))): Map<string, RegisteredMcpTool> {
    const todos = typeof this.todos === "function" ? this.todos(context) : this.todos;
    const prompts = getAgentPromptMessages(context.language).tools;
    const tools = new Map<string, RegisteredMcpTool>();
    const register = <T extends Record<string, unknown>>(
      toolId: string,
      inputSchema: z.ZodTypeAny,
      description: string,
      action: (input: any) => Promise<T> | T,
      summarize: (result: T) => string
    ) => {
      if (!toolIds.includes(toolId)) return;
      tools.set(toolId, server.registerTool(toolId, { description, inputSchema }, async (input) => {
        try {
          const result = await this.run(context, toolId, input, () => action(input), summarize);
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] };
        }
      }));
    };

    register("workspace_todo_create", workspaceMcpInputSchemas.workspace_todo_create,
      prompts.todoCreate, async ({ title, description }) => ({ todo: await todos.create({ workspaceId: context.workspaceId, title, description: description ?? "", actorId: context.agentId }) }),
      (result) => formatAgentPrompt(prompts.taskCreated, { title: result.todo.title }));

    register("workspace_todo_list", workspaceMcpInputSchemas.workspace_todo_list,
      prompts.todoList, async ({ query, status, limit }) => {
        const items = (await todos.list(context.workspaceId, query ?? "")).filter((todo) => !status || todo.status === status).slice(0, limit);
        return { todos: items, count: items.length, workspaceId: context.workspaceId };
      }, (result) => formatAgentPrompt(prompts.workspaceTasks, { count: result.count }));

    register("workspace_todo_get", workspaceMcpInputSchemas.workspace_todo_get, prompts.todoGet, async ({ todo_id }) => ({
      todo: await todos.get(context.workspaceId, todo_id)
    }), (result) => formatAgentPrompt(prompts.taskRead, { title: result.todo.title }));

    register("workspace_todo_update", workspaceMcpInputSchemas.workspace_todo_update(prompts.todoUpdateNeedsField),
      prompts.todoUpdate, async ({ todo_id, title, description }) => ({ todo: await todos.update({ workspaceId: context.workspaceId, todoId: todo_id, actorId: context.agentId, title, description }) }),
      (result) => formatAgentPrompt(prompts.taskUpdated, { title: result.todo.title }));

    register("workspace_todo_claim_next", workspaceMcpInputSchemas.workspace_todo_claim_next, prompts.todoClaimNext,
      async () => ({ todo: await todos.claimNext(context.workspaceId, context.agentId) }),
      (result) => result.todo ? `Claimed todo: ${result.todo.title}` : "No open todo is available.");

    register("workspace_todo_release", workspaceMcpInputSchemas.workspace_todo_release, prompts.todoRelease,
      async ({ todo_id }) => ({ todo: await todos.releaseClaim(context.workspaceId, todo_id, context.agentId) }),
      (result) => `Released todo: ${result.todo.title}`);

    for (const [toolId, status, description, summary] of [
      ["workspace_todo_complete", "done", prompts.todoComplete, prompts.taskCompleted],
      ["workspace_todo_reopen", "open", prompts.todoReopen, prompts.taskReopened]
    ] as const) {
      register(toolId, toolId === "workspace_todo_complete" ? workspaceMcpInputSchemas.workspace_todo_complete : workspaceMcpInputSchemas.workspace_todo_reopen, description, async ({ todo_id }) => ({
      todo: status === "done"
        ? await todos.completeClaim(context.workspaceId, todo_id, context.agentId)
        : await todos.reopen(context.workspaceId, todo_id, context.agentId)
      }), (result) => formatAgentPrompt(summary, { title: result.todo.title }));
    }

    register("workspace_todo_delete", workspaceMcpInputSchemas.workspace_todo_delete, prompts.todoDelete, async ({ todo_id }) => ({
      deletedTodo: await todos.delete(context.workspaceId, todo_id, context.agentId)
    }), (result) => formatAgentPrompt(prompts.taskDeleted, { title: result.deletedTodo.title }));

    const remote = this.remoteControl?.(context);
    const requireRemote = () => {
      if (!remote) throw new Error("Remote workspace control is unavailable.");
      return remote;
    };
    register("workspace_remote_list_directory", workspaceMcpInputSchemas.workspace_remote_list_directory, prompts.remoteListDirectory,
      async ({ connection_id, path }) => ({ entries: await requireRemote().listDirectory(connection_id, path) }), (result) => `${(result.entries as unknown[]).length} remote entries`);
    register("workspace_remote_read_file", workspaceMcpInputSchemas.workspace_remote_read_file, prompts.remoteReadFile,
      async ({ connection_id, path }) => await requireRemote().readFile(connection_id, path), () => "Remote file read");
    register("workspace_remote_write_file", workspaceMcpInputSchemas.workspace_remote_write_file, prompts.remoteWriteFile,
      async ({ connection_id, path, content }) => await requireRemote().writeFile(connection_id, path, content), () => "Remote file written");
    register("workspace_remote_exec", workspaceMcpInputSchemas.workspace_remote_exec, prompts.remoteExec,
      async ({ connection_id, cwd, command }) => await requireRemote().executeCommand(connection_id, cwd, command), (result) => `Remote command exited with code ${String(result.exitCode ?? "unknown")}`);
    return tools;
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
