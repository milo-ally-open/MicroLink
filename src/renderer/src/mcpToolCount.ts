import { WORKSPACE_MCP_TOOLS } from "../../shared/mcpToolGroups.ts";

export interface ActivePluginMcpGroup {
  toolIds: readonly string[];
}

export function countWorkspaceMcpTools(pluginGroups: readonly ActivePluginMcpGroup[]): number {
  return WORKSPACE_MCP_TOOLS.length + pluginGroups.reduce((total, group) => total + group.toolIds.length, 0);
}
