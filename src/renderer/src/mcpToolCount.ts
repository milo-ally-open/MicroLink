import { WORKSPACE_MCP_TOOLS } from "../../shared/mcpToolGroups.ts";

export interface ActivePluginMcpGroup {
  pluginId: string;
  pluginName: string;
  id: string;
  name: string;
  description: string;
  toolIds: readonly string[];
}

export interface PluginMcpCatalogEntry {
  id: string;
  name: string;
  enabled: boolean;
  status: string;
  mcpGroups?: readonly { id: string; name: string; description: string; toolIds: readonly string[] }[];
  mcpTools?: readonly { id: string }[];
}

/** Keep the panel aligned with tools registered by plugins that are running now. */
export function activePluginMcpGroups(plugins: readonly PluginMcpCatalogEntry[]): ActivePluginMcpGroup[] {
  return plugins.flatMap((plugin) => {
    if (!plugin.enabled || plugin.status !== "running") return [];
    const registered = new Set((plugin.mcpTools ?? []).map(({ id }) => id));
    const groups = (plugin.mcpGroups ?? []).flatMap((group) => {
      const toolIds = group.toolIds.filter((id) => registered.has(id));
      return toolIds.length ? [{ pluginId: plugin.id, pluginName: plugin.name, ...group, toolIds }] : [];
    });
    const grouped = new Set(groups.flatMap(({ toolIds }) => toolIds));
    const ungroupedToolIds = [...registered].filter((id) => !grouped.has(id));
    if (ungroupedToolIds.length) groups.push({
      pluginId: plugin.id,
      pluginName: plugin.name,
      id: "ungrouped",
      name: "",
      description: "",
      toolIds: ungroupedToolIds
    });
    return groups;
  });
}

export function countBuiltInMcpTools(): number { return WORKSPACE_MCP_TOOLS.length; }

export function countPluginMcpTools(pluginGroups: readonly ActivePluginMcpGroup[]): number {
  return pluginGroups.reduce((total, group) => total + group.toolIds.length, 0);
}

export function countWorkspaceMcpTools(pluginGroups: readonly ActivePluginMcpGroup[]): number {
  return countBuiltInMcpTools() + countPluginMcpTools(pluginGroups);
}
