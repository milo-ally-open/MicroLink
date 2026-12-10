/** Canonical Agent-facing VibeStudio MCP groups and their corresponding Skills. */
export const VIBESTUDIO_MCP_TOOL_GROUPS = [
  { id: "vibe-studio-plan", skillId: "vibe-studio-plan", tools: [
    "list_agents", "send_message", "ask_user_question",
    "workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update",
    "workspace_todo_reopen", "workspace_todo_delete"
  ] },
  { id: "vibe-studio-execute", skillId: "vibe-studio-execute", tools: [
    "workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"
  ] },
  { id: "vibe-studio-remote", skillId: "vibe-studio-remote", tools: [
    "workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"
  ] },
  { id: "vibe-studio-plugin", skillId: "vibe-studio-plugin", tools: [
    "vibestudio_plugin_list", "vibestudio_plugin_get", "vibestudio_plugin_create", "vibestudio_plugin_update", "vibestudio_plugin_set_enabled", "vibestudio_plugin_remove", "vibestudio_plugin_refresh"
  ] }
] as const;

export const VIBESTUDIO_MCP_TOOLS = VIBESTUDIO_MCP_TOOL_GROUPS.flatMap((group) => group.tools);
export type VibeStudioMcpToolId = (typeof VIBESTUDIO_MCP_TOOLS)[number];
export type WorkspaceMcpGroupId = (typeof VIBESTUDIO_MCP_TOOL_GROUPS)[number]["id"];

/** Kept as a compatibility export while older call sites migrate to the group registry. */
export const WORKSPACE_MCP_TOOLS = VIBESTUDIO_MCP_TOOLS;
export type WorkspaceMcpToolId = VibeStudioMcpToolId;
export const DEFAULT_WORKSPACE_MCP_TOOLS = VIBESTUDIO_MCP_TOOLS;

/** Skills add workflow guidance; tool visibility remains complete for every Agent. */
export function workspaceMcpToolsForSkillGroups(
  baseTools: readonly string[],
  _groupIds: readonly string[],
  communicationEnabled: boolean
): string[] {
  return communicationEnabled ? [...new Set(baseTools)] : [];
}

export const WORKSPACE_MCP_TOOL_GROUPS = VIBESTUDIO_MCP_TOOL_GROUPS.map((group) => ({
  id: group.id,
  name: group.id.replace(/^vibe-studio-/, "Vibe Studio ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
  toolIds: group.tools
}));
