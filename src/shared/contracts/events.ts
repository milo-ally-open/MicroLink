import type { AgentConnectionState, AgentId } from "./agent";
import type { HarnessId } from "./harness";
import type { SessionUpdateEvent } from "./acpSessionEvents";

export interface PermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

export type PermissionSource = "client-fs" | "harness-tool";

export interface PermissionRequestEvent {
  type: "permission_request";
  approvalId: string;
  roomId: string;
  agentId: AgentId;
  title: string;
  description: string;
  /** Who is asking: MicroLink's own file bridge, or a Harness tool. */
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

export type WorkspaceMcpOperationStatus = "running" | "succeeded" | "failed";

export interface WorkspaceMcpOperationEvent {
  type: "workspace_mcp_operation";
  presentation: "conversation" | "todo_panel";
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

export type AcpEvent =
  | WorkspaceMcpOperationEvent
  | { type: "workspace_todo_changed"; workspaceId: string; todoId: string; operation: "created" | "updated" | "deleted" }
  | { type: "question_request"; questionId: string; roomId: string; agentId: AgentId; question: string; options: Array<{ label: string; description?: string }>; allowCustom: boolean }
  | PermissionRequestEvent
  | { type: "permission_result"; roomId: string; agentId: AgentId; approvalId: string; source: PermissionSource; scope: "once" | "session"; decision: "allow" | "session" | "deny" | "cancelled"; title: string; target: string; at: number }
  | SessionUpdateEvent
  | AgentStatusEvent
  | { type: "auth_url"; roomId: string; agentId: AgentId; harnessId?: HarnessId; url: string; message: string; browserError?: string }
  | { type: "turn_complete"; roomId: string; agentId: AgentId }
  | { type: "agent_error"; roomId: string; agentId: AgentId; message: string }
  | { type: "file_written"; roomId: string; agentId: AgentId; path: string };
