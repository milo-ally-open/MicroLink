import assert from "node:assert/strict";
import test from "node:test";
import { mapAcpNotification } from "./AcpEventMapper.ts";

test("ACP assistant updates map to scoped, normalized events without Electron", () => {
  assert.deepEqual(mapAcpNotification({
    method: "session/update",
    params: { sessionId: "session-1", update: { sessionUpdate: "agent_message_chunk", content: "Working" } }
  }, { roomId: "room-1", agentId: "codex" }), {
    type: "session_update",
    roomId: "room-1",
    agentId: "codex",
    sessionId: "session-1",
    update: { kind: "message", mode: "append", content: "Working" }
  });
  assert.equal(mapAcpNotification({ method: "unknown/notification", params: {} }, { roomId: "room-1", agentId: "codex" }), null);
});

test("ACP tool activity is flattened and normalized", () => {
  assert.deepEqual(mapAcpNotification({
    method: "session/update",
    params: { update: {
      sessionUpdate: "tool_call_update",
      toolCall: { toolCallId: "call-1", name: "workspace_todo_list", rawInput: { status: "open" } },
      status: "completed",
      rawOutput: { todos: [] }
    } }
  }, { roomId: "room-2", agentId: "deepseek-1" }), {
    type: "session_update",
    roomId: "room-2",
    agentId: "deepseek-1",
    update: {
      kind: "tool_activity",
      phase: "updated",
      activity: {
        toolCallId: "call-1",
        name: "workspace_todo_list",
        rawInput: { status: "open" },
        status: "completed",
        rawOutput: { todos: [] }
      }
    }
  });
});

test("ACP plan and config updates are normalized; unsupported updates are ignored", () => {
  assert.deepEqual(mapAcpNotification({ method: "session/update", params: { update: {
    sessionUpdate: "plan",
    entries: [{ content: "Inspect", status: "completed" }, { content: "Implement", status: "in_progress" }]
  } } }, { roomId: "room-3", agentId: "codex" })?.update, {
    kind: "plan",
    entries: [{ content: "Inspect", status: "completed" }, { content: "Implement", status: "in_progress" }]
  });
  assert.deepEqual(mapAcpNotification({ method: "session/update", params: { update: {
    sessionUpdate: "config_option_update", configOptions: [{ id: "model" }]
  } } }, { roomId: "room-3", agentId: "codex" })?.update, {
    kind: "config_options", configOptions: [{ id: "model" }]
  });
  assert.equal(mapAcpNotification({ method: "session/update", params: { update: { sessionUpdate: "future_update" } } }, { roomId: "room-3", agentId: "codex" }), null);
});
