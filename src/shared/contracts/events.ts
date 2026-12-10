import type { AgentConnectionState, AgentId } from "./agent";
import type { HarnessId } from "./harness";
import type { SessionUpdateEvent } from "./acpSessionEvents";
import type { ApplicationDataCommand } from "./application";
import type { WorkspaceFileChange } from "./workspace";
import type { PluginCatalogSnapshot } from "./plugins";

export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export type PermissionSource = "client-fs" | "harness-tool" | "remote-command";

export interface PermissionRequestEvent {
  type: "permission_request";
  approvalId: string;
  roomId: string;
  agentId: AgentId;
  title: string;
  description: string;
  /** Who is asking: VibeStudio's own file bridge, or a Harness tool. */
  source: PermissionSource;
  /** `session` grants are remembered for the rest of this room/agent session. */
  scope: "once" | "session";
  toolCall?: Record<string, unknown>;
  options: PermissionOption[];
}

export interface AgentStatusEvent {
  type: "agent_status";
  roomId: string;
  agentId: AgentId;
  status: AgentConnectionState;
  detail?: string;
}

export interface AgentConnectionCheckEvent {
  type: "agent_connection_check";
  checkId: string;
  roomId: string;
  agentId: AgentId;
  status: "checking" | "succeeded" | "failed";
  detail?: string;
  at: number;
}

export type WorkspaceMcpOperationStatus = "running" | "succeeded" | "failed";

export interface WorkspaceMcpOperationEvent {
  type: "workspace_mcp_operation";
  operationId: string;
  workspaceId: string;
  roomId: string;
  agentId: AgentId;
  toolId: string;
  inputSummary: string;
  status: WorkspaceMcpOperationStatus;
  resultSummary?: string;
  result?: Record<string, unknown>;
  startedAt: number;
  updatedAt: number;
  error?: string;
}

export type CoreEvent =
  | { type: "plugin_catalog_changed"; catalog: PluginCatalogSnapshot }
  | { type: "plugin_browser_open_request"; pluginId: string; url: string }
  | AgentConnectionCheckEvent
  | { type: "application_data_changed"; command: Exclude<ApplicationDataCommand, { type: "initialize" }> }
  | WorkspaceMcpOperationEvent
  | { type: "workspace_todo_changed"; workspaceId: string; todoId: string; operation: "created" | "updated" | "deleted" }
  | { type: "workspace_file_changed"; subscriptionId: string; change: WorkspaceFileChange }
  | { type: "question_request"; questionId: string; roomId: string; agentId: AgentId; question: string; options: Array<{ label: string; description?: string }>; allowCustom: boolean }
  | { type: "question_result"; questionId: string; roomId: string; agentId: AgentId; outcome: "answered" | "cancelled" | "timed_out" | "shutdown"; at: number }
  | PermissionRequestEvent
  | { type: "permission_result"; roomId: string; agentId: AgentId; approvalId: string; source: PermissionSource; scope: "once" | "session"; decision: "allow" | "session" | "deny" | "cancelled" | "timed_out"; title: string; target: string; at: number }
  | SessionUpdateEvent
  | AgentStatusEvent
  | { type: "auth_url"; roomId: string; agentId: AgentId; harnessId?: HarnessId; url: string; message: string; browserError?: string }
  | { type: "turn_complete"; roomId: string; agentId: AgentId }
  | { type: "agent_error"; roomId: string; agentId: AgentId; message: string }
  | { type: "file_written"; roomId: string; agentId: AgentId; path: string };
