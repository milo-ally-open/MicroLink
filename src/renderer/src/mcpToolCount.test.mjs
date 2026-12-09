import test from "node:test";
import assert from "node:assert/strict";
import { activePluginMcpGroups, countWorkspaceMcpTools } from "./mcpToolCount.ts";

test("workspace MCP count includes only plugin tools from active groups", () => {
  assert.equal(countWorkspaceMcpTools([]), 22);
  const groups = activePluginMcpGroups([
    { id: "active", name: "Active", enabled: true, status: "running", mcpGroups: [{ id: "core", name: "Core", description: "", toolIds: ["a", "b"] }], mcpTools: [{ id: "a" }] },
    { id: "disabled", name: "Disabled", enabled: false, status: "stopped", mcpGroups: [{ id: "core", name: "Core", description: "", toolIds: ["c"] }], mcpTools: [{ id: "c" }] },
    { id: "starting", name: "Starting", enabled: true, status: "starting", mcpGroups: [{ id: "core", name: "Core", description: "", toolIds: ["d"] }], mcpTools: [{ id: "d" }] }
  ]);
  assert.deepEqual(groups.map(({ pluginId, toolIds }) => [pluginId, toolIds]), [["active", ["a"]]]);
  assert.equal(countWorkspaceMcpTools(groups), 23);
  assert.equal(countWorkspaceMcpTools(activePluginMcpGroups([
    { id: "active", name: "Active", enabled: false, status: "stopped", mcpGroups: [{ id: "core", name: "Core", description: "", toolIds: ["a"] }], mcpTools: [{ id: "a" }] }
  ])), 22);
});
