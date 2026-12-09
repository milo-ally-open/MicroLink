import type { AcpSessionUpdate, SessionUpdateEvent } from "../../../../../../shared/contracts/acp.ts";
import type { AgentId } from "../../../../../../shared/contracts/agent.ts";

export interface AcpNotificationContext { roomId: string; agentId: AgentId }

/** Maps protocol notifications into application events without Electron or process dependencies. */
export function mapAcpNotification(
  message: { method?: unknown; params?: Record<string, unknown> | null },
  context: AcpNotificationContext
): SessionUpdateEvent | null {
  if (message.method !== "session/update") return null;
  const params = message.params ?? {};
  const rawUpdate = asRecord(params.update);
  const updateKind = rawUpdate.sessionUpdate;
  let update: AcpSessionUpdate;

  if (updateKind === "agent_message_chunk" || updateKind === "agent_message") {
    update = {
      kind: "message",
      mode: updateKind === "agent_message" ? "replace" : "append",
      ...(typeof rawUpdate.messageId === "string" ? { messageId: rawUpdate.messageId } : {}),
      content: rawUpdate.content
    };
  } else if (updateKind === "tool_call" || updateKind === "tool_call_update") {
    const nestedCall = asRecord(rawUpdate.toolCall);
    const nestedTool = asRecord(rawUpdate.tool);
    const metadata = asRecord(rawUpdate._meta);
    const toolCallId = firstString(rawUpdate.toolCallId, nestedCall.toolCallId);
    const name = firstString(
      rawUpdate.name, rawUpdate.toolName, rawUpdate.tool_name,
      nestedCall.name, nestedCall.toolName, nestedCall.tool_name,
      metadata.toolName, metadata.tool_name,
      nestedTool.name, nestedTool.toolName, nestedTool.tool_name
    );
    const status = firstString(rawUpdate.status, nestedCall.status);
    const title = firstString(rawUpdate.title, nestedCall.title);
    const activity = {
      ...(toolCallId ? { toolCallId } : {}),
      ...(name ? { name } : {}),
      ...(firstString(rawUpdate.toolName, nestedCall.toolName) ? { toolName: firstString(rawUpdate.toolName, nestedCall.toolName) } : {}),
      ...(title ? { title } : {}),
      ...(status ? { status } : {}),
      ...(firstString(rawUpdate.kind, nestedCall.kind) ? { kind: firstString(rawUpdate.kind, nestedCall.kind) } : {}),
      ...((rawUpdate.rawInput ?? nestedCall.rawInput) !== undefined ? { rawInput: rawUpdate.rawInput ?? nestedCall.rawInput } : {}),
      ...((rawUpdate.rawOutput ?? nestedCall.rawOutput) !== undefined ? { rawOutput: rawUpdate.rawOutput ?? nestedCall.rawOutput } : {}),
      ...((rawUpdate.content ?? nestedCall.content) !== undefined ? { content: rawUpdate.content ?? nestedCall.content } : {}),
      ...(Object.keys(nestedTool).length ? { tool: pickNames(nestedTool) } : {}),
      ...(metadata.toolName !== undefined || metadata.tool_name !== undefined ? { metadata: pickNames(metadata) } : {})
    };
    update = {
      kind: "tool_activity",
      phase: updateKind === "tool_call" ? "started" : "updated",
      activity
    };
  } else if (updateKind === "plan" || updateKind === "plan_update") {
    const entries = Array.isArray(rawUpdate.entries) ? rawUpdate.entries : [];
    update = {
      kind: "plan",
      entries: entries.filter((entry) => entry && typeof entry === "object" && !Array.isArray(entry)).map((entry) => {
        const record = entry as Record<string, unknown>;
        return { content: record.content, ...(typeof record.status === "string" ? { status: record.status } : {}) };
      })
    };
  } else if (updateKind === "config_option_update") {
    update = { kind: "config_options", configOptions: rawUpdate.configOptions };
  } else {
    return null;
  }

  return {
    type: "session_update",
    roomId: context.roomId,
    agentId: context.agentId,
    ...(typeof params.sessionId === "string" ? { sessionId: params.sessionId } : {}),
    update
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function firstString(...values: unknown[]): string | undefined {
  return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()));
}

function pickNames(value: Record<string, unknown>): { name?: string; toolName?: string; tool_name?: string } {
  return {
    ...(typeof value.name === "string" ? { name: value.name } : {}),
    ...(typeof value.toolName === "string" ? { toolName: value.toolName } : {}),
    ...(typeof value.tool_name === "string" ? { tool_name: value.tool_name } : {})
  };
}
