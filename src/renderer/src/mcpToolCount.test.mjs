import test from "node:test";
import assert from "node:assert/strict";
import { countWorkspaceMcpTools } from "./mcpToolCount.ts";

test("workspace MCP count includes only plugin tools from active groups", () => {
  assert.equal(countWorkspaceMcpTools([]), 22);
  assert.equal(countWorkspaceMcpTools([{ toolIds: Array.from({ length: 10 }, (_, index) => `tool-${index}`) }]), 32);
  assert.equal(countWorkspaceMcpTools([{ toolIds: ["a", "b"] }, { toolIds: ["c"] }]), 25);
});
