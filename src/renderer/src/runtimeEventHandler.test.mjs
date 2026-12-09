import assert from "node:assert/strict";
import test from "node:test";
import { createRuntimeEventHandler } from "./runtimeEventHandler.ts";
import { isAgentRunning } from "./model.ts";

test("Agent running indicator reflects busy sessions in every conversation", () => {
  const status = {
    live: {
      codex: { id: "codex", state: "busy", sessions: [{ roomId: "other-room", status: "busy" }] }
    }
  };
  assert.equal(isAgentRunning(status, "codex"), true);
  assert.equal(isAgentRunning(status, "missing"), false);
  assert.equal(isAgentRunning({ live: { codex: { id: "codex", state: "online", sessions: [{ roomId: "other-room", status: "online" }] } } }, "codex"), false);
});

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
  return { handle, get conversation() { return conversation; }, addMessage(message) { conversation = { ...conversation, messages: [...conversation.messages, message] }; }, get status() { return status; }, todoRefreshes };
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

test("runtime event adapter clears a pending user question when another client answers", () => {
  let questions = [{ type: "question_request", questionId: "question-a", roomId: "room-a", agentId: "codex", question: "Continue?", options: [], allowCustom: true }];
  const harness = createRuntimeEventHandler({
    agents: () => [], status: () => undefined, conversations: () => undefined, updateConversation: () => undefined,
    appendMessage: () => undefined, settleAgentActivityMessages: () => undefined, plans: () => undefined,
    permissions: () => undefined, questions: (value) => { questions = typeof value === "function" ? value(questions) : value; },
    workspaceTodoChanged: () => undefined, toast: () => undefined, t: (key) => key
  });

  harness({ type: "question_result", questionId: "question-a", roomId: "room-a", agentId: "codex", outcome: "answered", at: 1 });
  assert.deepEqual(questions, []);
});

test("runtime event adapter updates one connection-check row from checking to success", () => {
  const harness = createHarness();
  const base = { type: "agent_connection_check", checkId: "check-a", roomId: "room-a", agentId: "codex", at: 10 };
  harness.handle({ ...base, status: "checking" });
  harness.handle({ ...base, status: "succeeded", at: 11 });
  const rows = harness.conversation.messages.filter((message) => message.kind === "connection_check");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].state, "succeeded");
  assert.equal(rows[0].text, "agentConnectionSucceeded");
});

test("runtime event adapter leaves the connection error and detail visible after failure", () => {
  const harness = createHarness();
  harness.handle({ type: "agent_connection_check", checkId: "check-fail", roomId: "room-a", agentId: "codex", status: "checking", at: 10 });
  harness.handle({ type: "agent_connection_check", checkId: "check-fail", roomId: "room-a", agentId: "codex", status: "failed", detail: "ACP initialize timed out", at: 20 });
  const row = harness.conversation.messages.find((message) => message.kind === "connection_check");
  assert.equal(row.state, "failed");
  assert.equal(row.detail, "ACP initialize timed out");
});

test("runtime event adapter fades the thinking placeholder when the first tool activity arrives", async () => {
  const harness = createHarness();
  harness.addMessage({ id: "thinking:room-a:codex:turn-a", kind: "thinking", agentId: "codex", text: "", state: "working", createdAt: 2 });
  harness.handle({ type: "session_update", roomId: "room-a", agentId: "codex", sessionId: "session-a", update: { kind: "tool_activity", phase: "started", activity: { toolCallId: "tool-a", name: "read_file", rawInput: { path: "README.md" }, status: "in_progress" } } });
  assert.equal(harness.conversation.messages.find((message) => message.kind === "thinking")?.state, "settling");
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.equal(harness.conversation.messages.some((message) => message.kind === "thinking"), false);
  assert.equal(harness.conversation.messages.some((message) => message.title === "read_file"), true);
});

test("ACP connection status does not replace the first-reply loading placeholder", () => {
  const harness = createHarness();
  harness.addMessage({ id: "thinking:room-a:codex:turn-b", kind: "thinking", agentId: "codex", text: "", state: "working", createdAt: 2 });
  harness.handle({ type: "agent_status", roomId: "room-a", agentId: "codex", status: "online" });
  assert.equal(harness.conversation.messages.find((message) => message.kind === "thinking")?.state, "working");
});
