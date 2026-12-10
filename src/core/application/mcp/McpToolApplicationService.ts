import { randomUUID } from "node:crypto";
import type { AgentId } from "../../../shared/contracts/agent";
import type { AppLanguage } from "../../../shared/contracts/application";
import type { WorkspaceMcpToolId } from "../../../shared/workspaceMcpTools";
import { formatAgentPrompt, getAgentPromptMessages } from "../../../shared/agentPromptI18n.ts";
import { isRemoteWorkspacePathReadOnly } from "../../../shared/workspaceRemotePermission.ts";
import type { AgentChatMember } from "../ports/AgentChatMember";
import type { ApplicationEventPublisher } from "../events/ApplicationEventBus";
import type { McpAgentPolicyPort } from "../ports/McpAgentPolicyPort";
import type { PermissionRequestPort } from "../ports/PermissionRequestPort";
import type { RemoteControlToolPort } from "../ports/RemoteControlToolPort";
import type { UserQuestionPort } from "../ports/UserQuestionPort";
import type { WorkspaceTodoToolPort } from "../ports/WorkspaceTodoToolPort";
import { AgentCollaborationError } from "../communication/AgentCollaborationApplicationService.ts";
import { WorkspaceTodoError } from "../../domain/workspace/WorkspaceTodo.ts";

export interface McpToolRegistration {
  roomId: string;
  workspaceId: string;
  agentId: AgentId;
  language: AppLanguage;
  enabledTools: readonly string[];
}

export interface McpToolCommunicationPort {
  listAgents(roomId: string, sourceAgentId: AgentId): AgentChatMember[];
  sendMessage(roomId: string, sourceAgentId: AgentId, targetAgentId: AgentId, message: string): Promise<{ messageId: string }> | { messageId: string };
}

export interface McpToolApplicationDependencies {
  todos: WorkspaceTodoToolPort;
  communication: McpToolCommunicationPort;
  questions: UserQuestionPort;
  remote: RemoteControlToolPort | null;
  permissions: PermissionRequestPort;
  agentPolicy: McpAgentPolicyPort;
  events: ApplicationEventPublisher;
}

export class McpToolApplicationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; this.name = "McpToolApplicationError"; }
}

/** Core use cases for VibeStudio MCP tools. Transport adapters authenticate and parse; policy and execution stay here. */
export class McpToolApplicationService {
  private readonly dependencies: McpToolApplicationDependencies;

  constructor(dependencies: McpToolApplicationDependencies) { this.dependencies = dependencies; }

  async invoke(registration: McpToolRegistration, toolId: WorkspaceMcpToolId, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!registration.enabledTools.includes(toolId)) throw new McpToolApplicationError("TOOL_NOT_ENABLED", "This tool is not enabled for the registered Agent.");
    const operationId = randomUUID();
    const startedAt = Date.now();
    const base = {
      operationId,
      workspaceId: registration.workspaceId,
      roomId: registration.roomId,
      agentId: registration.agentId,
      toolId,
      inputSummary: summarizeInput(input),
      startedAt
    };
    this.dependencies.events.publish({ type: "WorkspaceMcpOperation", ...base, status: "running", updatedAt: startedAt });
    try {
      const result = await this.execute(registration, toolId, input);
      this.dependencies.events.publish({
        type: "WorkspaceMcpOperation",
        ...base,
        status: "succeeded",
        resultSummary: summarizeResult(toolId, result, getAgentPromptMessages(registration.language).tools),
        result: boundedResult(result),
        updatedAt: Date.now()
      });
      return result;
    } catch (error) {
      const mapped = error instanceof AgentCollaborationError || error instanceof WorkspaceTodoError
        ? new McpToolApplicationError(error.code, error.message)
        : error;
      const message = mapped instanceof Error ? mapped.message : String(mapped);
      this.dependencies.events.publish({ type: "WorkspaceMcpOperation", ...base, status: "failed", error: message.slice(0, 1500), updatedAt: Date.now() });
      throw mapped;
    }
  }

  private async execute(registration: McpToolRegistration, toolId: WorkspaceMcpToolId, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { todos, communication, remote } = this.dependencies;
    const actorId = registration.agentId;
    switch (toolId) {
      case "list_agents": return { agents: communication.listAgents(registration.roomId, actorId) };
      case "send_message": {
        const targetAgentId = input.target_agent_id as AgentId;
        const message = input.message as string;
        const queued = await communication.sendMessage(registration.roomId, actorId, targetAgentId, message);
        return { ...queued, status: "queued", senderAgentId: actorId, targetAgentId, message };
      }
      case "workspace_todo_create": return { todo: await todos.create({ workspaceId: registration.workspaceId, title: input.title as string, description: (input.description as string | undefined) ?? "", actorId }) };
      case "workspace_todo_list": {
        const values = (await todos.list(registration.workspaceId, (input.query as string | undefined) ?? ""))
          .filter((todo) => !input.status || todo.status === input.status).slice(0, input.limit as number);
        return { todos: values, count: values.length, workspaceId: registration.workspaceId };
      }
      case "workspace_todo_get": return { todo: await todos.get(registration.workspaceId, input.todo_id as string) };
      case "workspace_todo_update": return { todo: await todos.update({ workspaceId: registration.workspaceId, todoId: input.todo_id as string, actorId, title: input.title as string | undefined, description: input.description as string | undefined }) };
      case "workspace_todo_claim_next": return { todo: await todos.claimNext(registration.workspaceId, actorId) };
      case "workspace_todo_complete": return { todo: await todos.completeClaim(registration.workspaceId, input.todo_id as string, actorId) };
      case "workspace_todo_release": return { todo: await todos.releaseClaim(registration.workspaceId, input.todo_id as string, actorId) };
      case "workspace_todo_reopen": return { todo: await todos.reopen(registration.workspaceId, input.todo_id as string, actorId) };
      case "workspace_todo_delete": return { deletedTodo: await todos.delete(registration.workspaceId, input.todo_id as string, actorId) };
      case "workspace_remote_list_directory": return { entries: await this.requireRemote(remote).listDirectory(registration.workspaceId, input.connection_id as string, input.path as string) };
      case "workspace_remote_read_file": return await this.requireRemote(remote).readFile(registration.workspaceId, input.connection_id as string, input.path as string);
      case "workspace_remote_write_file": return await this.writeRemoteFile(registration, input);
      case "workspace_remote_exec": return await this.executeRemoteCommand(registration, input);
      case "ask_user_question": {
        const prompts = getAgentPromptMessages(registration.language).tools;
        const answer = await this.dependencies.questions.ask({
          roomId: registration.roomId,
          agentId: registration.agentId,
          question: input.question as string,
          options: (input.options as Array<{ label: string; description?: string }> | undefined) ?? [],
          allowCustom: input.allow_custom !== false
        });
        return { text: answer ?? prompts.questionSkipped };
      }
      case "vibestudio_plugin_list":
      case "vibestudio_plugin_get":
      case "vibestudio_plugin_create":
      case "vibestudio_plugin_update":
      case "vibestudio_plugin_set_enabled":
      case "vibestudio_plugin_remove":
      case "vibestudio_plugin_refresh":
        throw new McpToolApplicationError("INVALID_MCP_ROUTE", "Plugin catalog tools must be handled by the plugin management group.");
    }
  }

  private async writeRemoteFile(registration: McpToolRegistration, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const remote = this.requireRemote(this.dependencies.remote);
    const connectionId = input.connection_id as string;
    const path = input.path as string;
    const profile = this.dependencies.agentPolicy.getPermissionProfile(registration.agentId);
    if (!profile) throw new McpToolApplicationError("PERMISSION_DENIED", "The registered Agent is no longer available.");
    if (profile.mode === "read-only") throw new McpToolApplicationError("PERMISSION_DENIED", "Remote file writes are disabled by this Agent's read-only permission mode.");
    if (isRemoteWorkspacePathReadOnly(profile.readOnlyFolders, connectionId, path)) throw new McpToolApplicationError("PERMISSION_DENIED", "This remote folder is marked read-only for this Agent.");
    return remote.writeFile(registration.workspaceId, connectionId, path, input.content as string);
  }

  private async executeRemoteCommand(registration: McpToolRegistration, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const remote = this.requireRemote(this.dependencies.remote);
    const connectionId = input.connection_id as string;
    const cwd = input.cwd as string;
    const command = input.command as string;
    remote.assertPathLinked(registration.workspaceId, connectionId, cwd);
    const profile = this.dependencies.agentPolicy.getPermissionProfile(registration.agentId);
    if (!profile) throw new McpToolApplicationError("PERMISSION_DENIED", "The registered Agent is no longer available.");
    if (profile.mode === "read-only") throw new McpToolApplicationError("PERMISSION_DENIED", "Remote commands are disabled by this Agent's read-only permission mode.");
    const fullAccess = profile.mode === "danger-full-access" || (profile.harnessProfile === "codex" && profile.codexMode === "full");
    const approval = fullAccess || await this.requestCommandApproval(registration, connectionId, cwd, command);
    if (!approval) throw new McpToolApplicationError("PERMISSION_DENIED", "The remote command was not approved.");
    return remote.executeCommand(registration.workspaceId, connectionId, cwd, command);
  }

  private async requestCommandApproval(registration: McpToolRegistration, connectionId: string, cwd: string, command: string): Promise<boolean> {
    const prompts = commandApprovalPrompts(registration.language);
    const hostName = this.dependencies.remote?.listConnections().find((item) => item.id === connectionId)?.name ?? connectionId;
    const commandPreview = command.length > 1000 ? `${command.slice(0, 1000)}…` : command;
    const optionId = await this.dependencies.permissions.request({
      roomId: registration.roomId,
      agentId: registration.agentId,
      source: "remote-command",
      scope: "once",
      title: prompts.title,
      description: prompts.description(hostName, cwd, commandPreview),
      toolCall: { connectionId, cwd, command },
      options: [{ optionId: "allow_once", name: prompts.allow, kind: "allow_once" }, { optionId: "reject_once", name: prompts.reject, kind: "reject_once" }]
    });
    return optionId === "allow_once";
  }

  private requireRemote(remote: RemoteControlToolPort | null): RemoteControlToolPort {
    if (!remote) throw new McpToolApplicationError("REMOTE_UNAVAILABLE", "Remote workspace control is unavailable.");
    return remote;
  }
}

function commandApprovalPrompts(language: AppLanguage): { title: string; allow: string; reject: string; description(host: string, cwd: string, command: string): string } {
  if (language === "en") return { title: "Approve remote command", allow: "Run once", reject: "Reject", description: (host, cwd, command) => `Run on ${host} from ${cwd}?\n\nCommand: ${command}` };
  if (language === "ja") return { title: "リモートコマンドを承認", allow: "今回実行", reject: "拒否", description: (host, cwd, command) => `${host} の ${cwd} で実行しますか？\n\nコマンド: ${command}` };
  return { title: "批准远程命令", allow: "仅执行一次", reject: "拒绝", description: (host, cwd, command) => `是否在 ${host} 的 ${cwd} 中运行？\n\n命令：${command}` };
}

function summarizeInput(input: Record<string, unknown>): string {
  let serialized: string;
  try { serialized = JSON.stringify(input); } catch { serialized = "{}"; }
  return serialized.length <= 600 ? serialized : `${serialized.slice(0, 600)}…`;
}

function boundedResult(result: Record<string, unknown>): Record<string, unknown> {
  const bounded = { ...result };
  if (typeof bounded.content === "string" && bounded.content.length > 1600) {
    bounded.content = `${bounded.content.slice(0, 1600)}\n…`;
    bounded.contentTruncated = true;
  }
  if (Array.isArray(bounded.entries) && bounded.entries.length > 50) {
    bounded.entries = bounded.entries.slice(0, 50);
    bounded.entriesTruncated = true;
  }
  try { if (JSON.stringify(bounded).length > 18_000) return { summary: "Result omitted from chat event because it exceeded the display size limit." }; }
  catch { return { summary: "Result could not be serialized for display." }; }
  return bounded;
}

function summarizeResult(toolId: WorkspaceMcpToolId, result: Record<string, unknown>, prompts: ReturnType<typeof getAgentPromptMessages>["tools"]): string {
  if (toolId === "list_agents") return formatAgentPrompt(prompts.agentsInChat, { count: (result.agents as unknown[] | undefined)?.length ?? 0 });
  if (toolId === "ask_user_question") {
    const answer = typeof result.text === "string" ? result.text : prompts.questionSkipped;
    return answer.length <= 1200 ? answer : `${answer.slice(0, 1200)}…`;
  }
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
