import assert from "node:assert/strict";
import test from "node:test";
import { groupToolActivities } from "./messageActivityGroups.ts";

const message = (id, agentId, kind = "activity") => ({ id, agentId, kind, text: "", createdAt: 1 });
const isToolActivity = (item) => item.kind === "activity" && item.id.startsWith("tool:");

test("groups adjacent tool calls from the same Agent", () => {
  const units = groupToolActivities([
    message("tool:room:a:1", "a"),
    message("tool:room:a:2", "a"),
    message("tool:room:a:3", "a")
  ], isToolActivity);

  assert.equal(units.length, 1);
  assert.equal(units[0].type, "activity_group");
  assert.equal(units[0].agentId, "a");
  assert.deepEqual(units[0].messages.map((item) => item.id), ["tool:room:a:1", "tool:room:a:2", "tool:room:a:3"]);
});

test("keeps groups separate across Agents and ordinary chat messages", () => {
  const units = groupToolActivities([
    message("tool:room:a:1", "a"), message("tool:room:a:2", "a"),
    message("tool:room:b:1", "b"), message("tool:room:b:2", "b"),
    message("assistant:reply", "a", "assistant"),
    message("tool:room:a:3", "a"), message("tool:room:a:4", "a")
  ], isToolActivity);

  assert.deepEqual(units.map((unit) => unit.type), ["activity_group", "activity_group", "message", "activity_group"]);
  assert.deepEqual(units.filter((unit) => unit.type === "activity_group").map((unit) => unit.agentId), ["a", "b", "a"]);
});

test("wraps one tool activity in the same one-step group", () => {
  const units = groupToolActivities([message("tool:room:a:1", "a")], isToolActivity);
  assert.equal(units.length, 1);
  assert.equal(units[0].type, "activity_group");
  assert.equal(units[0].messages.length, 1);
});

test("MCP operations are ordinary steps in the same activity group", () => {
  const mcpTodo = { ...message("workspace-mcp:todo", "a"), workspaceMcp: { toolId: "workspace_todo_list" } };
  const mcpTodoSecond = { ...message("workspace-mcp:todo-2", "a"), workspaceMcp: { toolId: "workspace_todo_get" } };
  const units = groupToolActivities([
    message("tool:room:a:1", "a"), mcpTodo,
    message("tool:room:a:2", "a"), mcpTodoSecond,
    message("tool:room:a:3", "a")
  ], (item) => isToolActivity(item) || Boolean(item.workspaceMcp));

  assert.equal(units.length, 1);
  assert.equal(units[0].type, "activity_group");
  assert.deepEqual(units[0].messages.map((item) => item.id), ["tool:room:a:1", "workspace-mcp:todo", "tool:room:a:2", "workspace-mcp:todo-2", "tool:room:a:3"]);
});
