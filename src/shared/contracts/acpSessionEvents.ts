/** ACP notifications after protocol normalization, safe to consume across IPC. */
export interface AcpToolActivityUpdate {
  toolCallId?: string;
  name?: string;
  toolName?: string;
  title?: string;
  status?: string;
  rawInput?: unknown;
  rawOutput?: unknown;
  content?: unknown;
  kind?: string;
  tool?: { name?: string; toolName?: string; tool_name?: string };
  metadata?: { toolName?: string; tool_name?: string };
}

export type AcpSessionUpdate =
  | { kind: "message"; mode: "append" | "replace"; messageId?: string; content: unknown }
  | { kind: "tool_activity"; phase: "started" | "updated"; activity: AcpToolActivityUpdate }
  | { kind: "plan"; entries: Array<{ content: unknown; status?: string }> }
  | { kind: "config_options"; configOptions: unknown };

export interface SessionUpdateEvent {
  type: "session_update";
  roomId: string;
  agentId: string;
  sessionId?: string;
  update: AcpSessionUpdate;
}
