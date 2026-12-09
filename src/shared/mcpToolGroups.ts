/** Canonical Agent-facing MicroLink MCP groups and their corresponding Skills. */
export const MICROLINK_MCP_TOOL_GROUPS = [
  { id: "microlink-plan", skillId: "microlink-plan", tools: [
    "list_agents", "send_message", "ask_user_question",
    "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
    "workspace_todo_reopen", "workspace_todo_delete"
  ] },
  { id: "microlink-execute", skillId: "microlink-execute", tools: [
    "workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"
  ] },
  { id: "microlink-remote", skillId: "microlink-remote", tools: [
    "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
  ] },
  { id: "microlink-plugin", skillId: "microlink-plugin", tools: [
    "microlink_plugin_list", "microlink_plugin_get", "microlink_plugin_create", "microlink_plugin_update", "microlink_plugin_set_enabled", "microlink_plugin_remove"
  ] }
] as const;

export const MICROLINK_MCP_TOOLS = MICROLINK_MCP_TOOL_GROUPS.flatMap((group) => group.tools);
export type MicrolinkMcpToolId = (typeof MICROLINK_MCP_TOOLS)[number];
export type WorkspaceMcpGroupId = (typeof MICROLINK_MCP_TOOL_GROUPS)[number]["id"];

/** Kept as a compatibility export while older call sites migrate to the group registry. */
export const WORKSPACE_MCP_TOOLS = MICROLINK_MCP_TOOLS;
export type WorkspaceMcpToolId = MicrolinkMcpToolId;
export const DEFAULT_WORKSPACE_MCP_TOOLS = MICROLINK_MCP_TOOLS;

/** Skills add workflow guidance; tool visibility remains complete for every Agent. */
export function workspaceMcpToolsForSkillGroups(
  baseTools: readonly string[],
  _groupIds: readonly string[],
  communicationEnabled: boolean
): string[] {
  return communicationEnabled ? [...new Set(baseTools)] : [];
}

export const WORKSPACE_MCP_TOOL_GROUPS = MICROLINK_MCP_TOOL_GROUPS.map((group) => ({
  id: group.id,
  name: group.id.replace(/^microlink-/, "MicroLink ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
  toolIds: group.tools
}));
