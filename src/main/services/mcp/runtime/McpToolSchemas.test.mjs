import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceMcpInputSchemaMap, workspaceMcpInputSchemas } from "./McpToolSchemas.ts";
import { DEFAULT_WORKSPACE_MCP_TOOLS, WORKSPACE_MCP_TOOLS, WORKSPACE_MCP_TOOL_GROUPS, workspaceMcpToolsForSkillGroups } from "../../../../shared/workspaceMcpTools.ts";

test("MCP Host and Core API adapters share one schema for every registered tool", () => {
  const apiSchemas = createWorkspaceMcpInputSchemaMap();
  assert.deepEqual(Object.keys(apiSchemas).sort(), [...WORKSPACE_MCP_TOOLS].sort());
  for (const toolId of WORKSPACE_MCP_TOOLS) {
    if (toolId === "workspace_todo_update") continue;
    assert.equal(apiSchemas[toolId], workspaceMcpInputSchemas[toolId]);
  }
  assert.equal(typeof workspaceMcpInputSchemas.workspace_todo_update, "function");
});

test("shared MCP schemas normalize inputs and reject malformed commands consistently", () => {
  const apiSchemas = createWorkspaceMcpInputSchemaMap();
  const validMessage = { target_agent_id: "agent-1", message: "  hello  " };
  assert.deepEqual(workspaceMcpInputSchemas.send_message.parse(validMessage), { target_agent_id: "agent-1", message: "hello" });
  assert.deepEqual(apiSchemas.send_message.parse(validMessage), { target_agent_id: "agent-1", message: "hello" });
  assert.equal(apiSchemas.workspace_remote_exec.safeParse({ connection_id: "host-1", cwd: "/work", command: "  " }).success, false);
  assert.equal(apiSchemas.ask_user_question.safeParse({ question: "  " }).success, false);
  assert.equal(apiSchemas.workspace_todo_update.safeParse({ todo_id: "todo-1" }).error.issues[0]?.message, "Provide a workspace todo field to update.");
  assert.equal(workspaceMcpInputSchemas.workspace_todo_update("localized").safeParse({ todo_id: "todo-1" }).error.issues[0]?.message, "localized");
  const update = apiSchemas.workspace_todo_update.safeParse({ todo_id: "todo-1", status: "done" });
  assert.equal(update.success, false, "Plan todo edits must not accept execution status");
});

test("each MCP tool belongs to exactly one Skill group while remaining discoverable", async () => {
  const grouped = WORKSPACE_MCP_TOOL_GROUPS.flatMap(({ toolIds }) => [...toolIds]);
  assert.equal(new Set(grouped).size, grouped.length);
  assert.deepEqual(new Set(grouped), new Set(WORKSPACE_MCP_TOOLS));
  assert.deepEqual(WORKSPACE_MCP_TOOL_GROUPS.map(({ id }) => id), ["vibe-studio-plan", "vibe-studio-execute", "vibe-studio-remote", "vibe-studio-plugin"]);
});

test("Skill selection never hides enabled Workspace MCP tools from Agents", () => {
  const expected = [...DEFAULT_WORKSPACE_MCP_TOOLS];
  const selections = [
    [],
    ["vibe-studio-plan"],
    ["vibe-studio-execute"],
    ["vibe-studio-remote"],
    ["vibe-studio-plugin"],
    ["vibe-studio-plan", "vibe-studio-execute", "vibe-studio-remote", "vibe-studio-plugin"]
  ];

  for (const selectedSkillGroups of selections) {
    assert.deepEqual(workspaceMcpToolsForSkillGroups(DEFAULT_WORKSPACE_MCP_TOOLS, selectedSkillGroups, true), expected);
  }
  assert.deepEqual(workspaceMcpToolsForSkillGroups(DEFAULT_WORKSPACE_MCP_TOOLS, ["vibe-studio-plan"], false), []);
});
