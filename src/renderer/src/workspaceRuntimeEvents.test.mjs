import assert from "node:assert/strict";
import test from "node:test";
import { routeWorkspaceRuntimeEvent } from "./workspaceRuntimeEvents.ts";
import { applyWorkspaceMcpOperation } from "./model.ts";
import { groupToolActivities } from "./messageActivityGroups.ts";

test("workspace todo changes preserve the originating workspace scope", () => {
  const active = { type: "workspace_todo_changed", workspaceId: "workspace-a", todoId: "todo-1", operation: "updated" };
  const inactive = { ...active, workspaceId: "workspace-b" };

  assert.deepEqual(routeWorkspaceRuntimeEvent(active), { type: "refresh_todos", workspaceId: "workspace-a" });
  assert.deepEqual(routeWorkspaceRuntimeEvent(inactive), { type: "refresh_todos", workspaceId: "workspace-b" });
});

test("workspace MCP operations are rendered as ordinary activity steps", () => {
  const todoOperation = {
    type: "workspace_mcp_operation", operationId: "op-1", workspaceId: "workspace-a",
    roomId: "room-a", agentId: "agent-a", toolId: "renamed_todo_operation", inputSummary: "{}", status: "running", startedAt: 1, updatedAt: 1
  };
  const chatOperation = { ...todoOperation, toolId: "send_message" };

  assert.deepEqual(routeWorkspaceRuntimeEvent(todoOperation), { type: "apply_chat_operation", event: todoOperation });
  assert.deepEqual(routeWorkspaceRuntimeEvent(chatOperation), { type: "apply_chat_operation", event: chatOperation });
  assert.equal(routeWorkspaceRuntimeEvent({ type: "turn_complete", roomId: "room-a", agentId: "agent-a" }), null);

  const conversation = { id: "room-a", workspaceId: "workspace-a", title: "Chat", createdAt: 0, updatedAt: 0, agentIds: ["agent-a"], messages: [] };
  const updated = applyWorkspaceMcpOperation([conversation], todoOperation)[0];
  assert.equal(updated.messages[0].kind, "activity");
  assert.equal(updated.messages[0].title, "renamed_todo_operation");
  const units = groupToolActivities(updated.messages, (message) => message.kind === "activity" && (message.id.startsWith("tool:") || Boolean(message.workspaceMcp)));
  assert.equal(units[0].type, "activity_group");
  assert.equal(units[0].messages.length, 1);
});

test("send_message keeps its gray delivery bubble and also records the call in ordinary steps", () => {
  const conversation = { id: "room-a", workspaceId: "workspace-a", title: "Chat", createdAt: 0, updatedAt: 0, agentIds: ["agent-a", "agent-b"], messages: [] };
  const event = {
    type: "workspace_mcp_operation", operationId: "send-1", workspaceId: "workspace-a",
    roomId: "room-a", agentId: "agent-a", toolId: "send_message", inputSummary: JSON.stringify({ target_agent_id: "agent-b", message: "Please review" }), status: "running", startedAt: 10, updatedAt: 10
  };
  const running = applyWorkspaceMcpOperation([conversation], event)[0];
  assert.deepEqual(running.messages.map((message) => message.mcpPresentation ?? message.kind), ["send_message", "activity"]);
  const succeeded = applyWorkspaceMcpOperation([running], {
    ...event, status: "succeeded", updatedAt: 20,
    result: { targetAgentId: "agent-b", message: "Please review" }, resultSummary: "Message queued"
  })[0];
  const [deliveryBubble, toolCall] = succeeded.messages;
  assert.equal(deliveryBubble.workspaceMcp.status, "succeeded");
  assert.equal(deliveryBubble.workspaceMcp.result.message, "Please review");
  assert.equal(toolCall.kind, "activity");
  const units = groupToolActivities(succeeded.messages,
    (message) => !message.mcpPresentation && (message.kind === "activity" || message.kind === "workspace_mcp") && (message.id.startsWith("tool:") || Boolean(message.workspaceMcp)));
  assert.deepEqual(units.map((unit) => unit.type), ["message", "activity_group"]);
  assert.equal(units[1].messages.length, 1);
});
