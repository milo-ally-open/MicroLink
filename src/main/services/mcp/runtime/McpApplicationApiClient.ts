import type { WorkspaceTodo } from "../../../../shared/contracts/workspace";
import type { WorkspaceTodoToolPort } from "../../../../core/application/ports/WorkspaceTodoToolPort";
import type { AgentChatMember } from "../../../../core/application/ports/AgentChatMember";

interface ApiSuccess<T> { ok: true; result: T }
interface ApiFailure { ok: false; error?: { code?: string; message?: string } }

/** Narrow RPC client used only by the MCP Host. */
export class McpApplicationApiClient {
  private readonly endpoint: string;
  private readonly apiToken: string;

  constructor(endpoint: string, apiToken: string) {
    this.endpoint = endpoint;
    this.apiToken = apiToken;
  }

  workspaceTodos(registrationToken: string): WorkspaceTodoToolPort {
    return {
      create: async ({ workspaceId: _workspaceId, title, description }) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_create", { title, description })).todo,
      list: async (_workspaceId, query) => (await this.invoke<{ todos: WorkspaceTodo[] }>(registrationToken, "workspace_todo_list", { query, limit: 100 })).todos,
      get: async (_workspaceId, todoId) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_get", { todo_id: todoId })).todo,
      update: async ({ todoId, title, description, status: _status }) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_update", { todo_id: todoId, title, description })).todo,
      claimNext: async (_workspaceId, _actorId) => (await this.invoke<{ todo: WorkspaceTodo | null }>(registrationToken, "workspace_todo_claim_next", {})).todo,
      completeClaim: async (_workspaceId, todoId, _actorId) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_complete", { todo_id: todoId })).todo,
      releaseClaim: async (_workspaceId, todoId, _actorId) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_release", { todo_id: todoId })).todo,
      complete: async (_workspaceId, todoId, _actorId) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_complete", { todo_id: todoId })).todo,
      reopen: async (_workspaceId, todoId, _actorId) => (await this.invoke<{ todo: WorkspaceTodo }>(registrationToken, "workspace_todo_reopen", { todo_id: todoId })).todo,
      delete: async (_workspaceId, todoId, _actorId) => (await this.invoke<{ deletedTodo: WorkspaceTodo }>(registrationToken, "workspace_todo_delete", { todo_id: todoId })).deletedTodo
    };
  }

  async listAgents(registrationToken: string, _roomId: string, _agentId: string): Promise<AgentChatMember[]> {
    return (await this.invoke<{ agents: AgentChatMember[] }>(registrationToken, "list_agents", {})).agents;
  }

  async invokePluginTool(registrationToken: string, pluginId: string, toolId: string, input: unknown): Promise<unknown> {
    return this.invoke(registrationToken, `plugin_${pluginId.replaceAll("-", "_")}__${toolId.replaceAll("-", "_")}`, input);
  }

  async invokePluginCatalogTool(registrationToken: string, toolId: string, input: unknown): Promise<unknown> {
    return this.invoke(registrationToken, toolId, input);
  }

  async sendMessage(registrationToken: string, roomId: string, agentId: string, targetAgentId: string, message: string): Promise<{ messageId: string }> {
    const result = await this.invoke<{ messageId: string }>(registrationToken, "send_message", { target_agent_id: targetAgentId, message });
    return { messageId: result.messageId };
  }

  async askQuestion(registrationToken: string, roomId: string, agentId: string, question: string, options: Array<{ label: string; description?: string }>, allowCustom: boolean): Promise<string | null> {
    const result = await this.invoke<{ text: string | null }>(registrationToken, "ask_user_question", { question, options, allow_custom: allowCustom });
    return result.text;
  }

  workspaceRemoteControl(registrationToken: string): {
    listDirectory(connectionId: string, remotePath: string): Promise<Array<Record<string, unknown>>>;
    readFile(connectionId: string, remotePath: string): Promise<Record<string, unknown>>;
    writeFile(connectionId: string, remotePath: string, content: string): Promise<Record<string, unknown>>;
    executeCommand(connectionId: string, cwd: string, command: string): Promise<Record<string, unknown>>;
  } {
    return {
      listDirectory: async (connection_id, path) => (await this.invoke<{ entries: Array<Record<string, unknown>> }>(registrationToken, "workspace_remote_list_directory", { connection_id, path })).entries,
      readFile: (connection_id, path) => this.invoke(registrationToken, "workspace_remote_read_file", { connection_id, path }),
      writeFile: (connection_id, path, content) => this.invoke(registrationToken, "workspace_remote_write_file", { connection_id, path, content }),
      executeCommand: (connection_id, cwd, command) => this.invoke(registrationToken, "workspace_remote_exec", { connection_id, cwd, command })
    };
  }

  private async invoke<T>(registrationToken: string, toolId: string, input: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ registrationToken, toolId, input })
      });
    } catch (error) {
      throw new Error(`VibeStudio application API is unavailable: ${error instanceof Error ? error.message : String(error)}`);
    }
    let body: ApiSuccess<T> | ApiFailure;
    try { body = await response.json() as ApiSuccess<T> | ApiFailure; }
    catch { throw new Error(`VibeStudio application API returned HTTP ${response.status} without a valid response.`); }
    if (!response.ok || !body.ok) throw new Error(body.ok ? `VibeStudio application API failed with HTTP ${response.status}.` : body.error?.message ?? "VibeStudio application API rejected the request.");
    return body.result;
  }
}
