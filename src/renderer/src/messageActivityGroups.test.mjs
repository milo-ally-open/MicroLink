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

test("hidden workspace activity does not split visible tool steps", () => {
  const hiddenTodo = message("workspace-todo", "a", "workspace_mcp");
  const units = groupToolActivities([
    message("tool:room:a:1", "a"), hiddenTodo,
    message("tool:room:a:2", "a"), hiddenTodo,
    message("tool:room:a:3", "a")
  ], isToolActivity, (item) => item.kind !== "workspace_mcp");

  assert.equal(units.length, 1);
  assert.equal(units[0].type, "activity_group");
  assert.deepEqual(units[0].messages.map((item) => item.id), ["tool:room:a:1", "tool:room:a:2", "tool:room:a:3"]);
});
