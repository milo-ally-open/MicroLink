import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceMcpInputSchemaMap, workspaceMcpInputSchemas } from "./McpToolSchemas.ts";
import { WORKSPACE_MCP_TOOLS } from "../../../shared/workspaceMcpTools.ts";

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
});
