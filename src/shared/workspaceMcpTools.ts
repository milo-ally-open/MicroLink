export const WORKSPACE_MCP_TOOLS = [
  "list_agents", "send_message", "ask_user_question",
  "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
  "workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release", "workspace_todo_reopen", "workspace_todo_delete",
  "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
] as const;

export type WorkspaceMcpToolId = typeof WORKSPACE_MCP_TOOLS[number];
export type WorkspaceMcpPresentation = "conversation" | "todo_panel";

export function workspaceMcpPresentationForTool(toolId: string): WorkspaceMcpPresentation {
  return toolId.startsWith("workspace_todo_") ? "todo_panel" : "conversation";
}

export const DEFAULT_WORKSPACE_MCP_TOOLS = WORKSPACE_MCP_TOOLS;

export const WORKSPACE_MCP_TOOL_GROUPS = [
  { id: "microlink-plan", name: "MicroLink Plan", toolIds: [
    "list_agents", "send_message", "ask_user_question",
    "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
    "workspace_todo_reopen", "workspace_todo_delete"
  ] },
  { id: "microlink-execute", name: "MicroLink Execute", toolIds: [
    "workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"
  ] },
  { id: "microlink-remote", name: "MicroLink Remote", toolIds: [
    "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
  ] }
] as const satisfies ReadonlyArray<{ id: string; name: string; toolIds: readonly WorkspaceMcpToolId[] }>;

export type WorkspaceMcpGroupId = typeof WORKSPACE_MCP_TOOL_GROUPS[number]["id"];
