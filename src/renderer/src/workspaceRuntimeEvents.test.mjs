import assert from "node:assert/strict";
import test from "node:test";
import { routeWorkspaceRuntimeEvent } from "./workspaceRuntimeEvents.ts";

test("workspace todo changes preserve the originating workspace scope", () => {
  const active = { type: "workspace_todo_changed", workspaceId: "workspace-a", todoId: "todo-1", operation: "updated" };
  const inactive = { ...active, workspaceId: "workspace-b" };

  assert.deepEqual(routeWorkspaceRuntimeEvent(active), { type: "refresh_todos", workspaceId: "workspace-a" });
  assert.deepEqual(routeWorkspaceRuntimeEvent(inactive), { type: "refresh_todos", workspaceId: "workspace-b" });
});

test("workspace MCP operations from every presentation are shown in the conversation", () => {
  const todoOperation = {
    type: "workspace_mcp_operation", presentation: "todo_panel", operationId: "op-1", workspaceId: "workspace-a",
    roomId: "room-a", agentId: "agent-a", toolId: "renamed_todo_operation", inputSummary: "{}", status: "running", startedAt: 1, updatedAt: 1
  };
  const chatOperation = { ...todoOperation, presentation: "conversation", toolId: "send_message" };

  assert.deepEqual(routeWorkspaceRuntimeEvent(todoOperation), { type: "apply_chat_operation", event: todoOperation });
  assert.deepEqual(routeWorkspaceRuntimeEvent(chatOperation), { type: "apply_chat_operation", event: chatOperation });
  assert.equal(routeWorkspaceRuntimeEvent({ type: "turn_complete", roomId: "room-a", agentId: "agent-a" }), null);
});
