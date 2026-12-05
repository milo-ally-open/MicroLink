import assert from "node:assert/strict";
import test from "node:test";
import { createRuntimeEventHandler } from "./runtimeEventHandler.ts";

function createHarness() {
  let conversation = {
    id: "room-a", workspaceId: "workspace-a", title: "Test", createdAt: 1, updatedAt: 1, agentIds: ["codex"],
    messages: [{ id: "tool:room-a:codex:todo-call", kind: "activity", agentId: "codex", text: "", title: "Unknown tool", state: "completed", createdAt: 1 }]
  };
  let status = null;
  const todoRefreshes = [];
  const noopSetter = () => undefined;
  const handle = createRuntimeEventHandler({
    agents: () => [],
    status: (value) => { status = typeof value === "function" ? value(status) : value; },
    conversations: noopSetter,
    updateConversation: (roomId, update) => { if (roomId === conversation.id) conversation = update(conversation); },
    appendMessage: (roomId, message) => { if (roomId === conversation.id) conversation = { ...conversation, messages: [...conversation.messages, message] }; },
    settleAgentActivityMessages: noopSetter,
    plans: noopSetter,
    permissions: noopSetter,
    questions: noopSetter,
    workspaceTodoChanged: (workspaceId) => todoRefreshes.push(workspaceId),
    toast: noopSetter,
    t: (key) => key
  });
  return { handle, get conversation() { return conversation; }, get status() { return status; }, todoRefreshes };
}

test("runtime event adapter streams messages and suppresses workspace tool traces", () => {
  const harness = createHarness();
  harness.handle({
    type: "session_update", roomId: "room-a", agentId: "codex", sessionId: "session-a",
    update: { kind: "message", messageId: "message-a", mode: "append", content: "Hello" }
  });
  assert.equal(harness.conversation.messages.at(-1).text, "Hello");
  assert.equal(harness.conversation.messages.at(-1).state, "streaming");

  harness.handle({
    type: "session_update", roomId: "room-a", agentId: "codex", sessionId: "session-a",
    update: { kind: "tool_activity", phase: "updated", activity: { toolCallId: "todo-call", name: "workspace_todo_update", rawInput: { todo_id: "todo-1" }, status: "completed" } }
  });
  assert.equal(harness.conversation.messages.some((message) => message.id === "tool:room-a:codex:todo-call"), false);
});

test("runtime event adapter forwards todo refresh by workspace id", () => {
  const harness = createHarness();
  harness.handle({ type: "workspace_todo_changed", workspaceId: "workspace-b", todoId: "todo-1", operation: "updated" });
  assert.deepEqual(harness.todoRefreshes, ["workspace-b"]);
});
