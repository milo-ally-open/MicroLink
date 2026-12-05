export const WORKSPACE_MCP_TOOLS = [
  "list_agents", "send_message", "ask_user_question",
  "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
  "workspace_todo_complete", "workspace_todo_reopen", "workspace_todo_delete",
  "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
] as const;

export type WorkspaceMcpToolId = typeof WORKSPACE_MCP_TOOLS[number];
export type WorkspaceMcpPresentation = "conversation" | "todo_panel";

export function workspaceMcpPresentationForTool(toolId: string): WorkspaceMcpPresentation {
  return toolId.startsWith("workspace_todo_") ? "todo_panel" : "conversation";
}

export const DEFAULT_WORKSPACE_MCP_TOOLS = WORKSPACE_MCP_TOOLS;

export const WORKSPACE_MCP_TOOL_GROUPS = [
  { id: "collaboration", toolIds: ["list_agents", "send_message", "ask_user_question"] },
  { id: "todos", toolIds: [
    "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
    "workspace_todo_complete", "workspace_todo_reopen", "workspace_todo_delete"
  ] },
  { id: "remote_control", toolIds: [
    "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
  ] }
] as const satisfies ReadonlyArray<{ id: string; toolIds: readonly WorkspaceMcpToolId[] }>;
