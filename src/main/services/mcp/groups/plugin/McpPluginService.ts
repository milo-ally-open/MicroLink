import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";

export interface PluginCatalogMcpPort {
  list(): Promise<unknown> | unknown;
  get(pluginId: string): Promise<unknown> | unknown;
  create(input: { id: string; name: string; description: string }): Promise<unknown>;
  update(input: { id: string; name?: string; description?: string }): Promise<unknown>;
  setEnabled(pluginId: string, enabled: boolean): Promise<unknown>;
  remove(pluginId: string): Promise<unknown>;
}

const pluginId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(400);

/** Agent-facing catalog and lifecycle operations for user-level MicroLink packages. */
export class McpPluginService {
  constructor(private readonly catalog: PluginCatalogMcpPort) {}

  registerTools(server: McpServer): Map<string, RegisteredMcpTool> {
    const tools = new Map<string, RegisteredMcpTool>();
    const register = (id: string, toolDescription: string, inputSchema: z.ZodTypeAny, run: (input: any) => Promise<unknown> | unknown) => {
      tools.set(id, server.registerTool(id, { description: toolDescription, inputSchema }, async (input) => {
        try { return { content: [{ type: "text" as const, text: JSON.stringify(await run(input), null, 2) }] }; }
        catch (error) { return { isError: true, content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }] }; }
      }));
    };
    register("microlink_plugin_list", "List user-installed and built-in MicroLink packages with their renderer panels, MCP tools, Skills, and enabled/runtime status. Built-in Browser and Terminal are project-owned and immutable.", z.object({}), () => this.catalog.list());
    register("microlink_plugin_get", "Inspect one MicroLink package manifest and runtime state, including its renderer panel entries and registered backend MCP tools.", z.object({ plugin_id: pluginId }), ({ plugin_id }) => this.catalog.get(plugin_id));
    register("microlink_plugin_create", "Scaffold a complete MicroLink Node.js package: package.json, backend entry (index.mjs), sandboxed Renderer panel (renderer/index.html, index.js, style.css), Agent Skill, and matching MCP group. The working scaffold is enabled immediately and hot reloads as its files change. Implement the requested feature in both layers, route Renderer-to-backend calls through registered actions, and keep the Skill tool list aligned with package.json#microlink.mcpGroups.", z.object({ plugin_id: pluginId, name, description }), ({ plugin_id, name: pluginName, description: pluginDescription }) => this.catalog.create({ id: plugin_id, name: pluginName, description: pluginDescription }));
    register("microlink_plugin_update", "Update only the display name or description in a user-installed package manifest. To change backend behavior, renderer UI, MCP tools, Skills, or MCP group membership, edit the corresponding files in that package and keep the manifest, Skill, and registered tool IDs consistent.", z.object({ plugin_id: pluginId, name: name.optional(), description: description.optional() }).refine((value) => value.name !== undefined || value.description !== undefined, "Provide a name or description to update."), ({ plugin_id, ...updates }) => this.catalog.update({ id: plugin_id, ...updates }));
    register("microlink_plugin_set_enabled", "Enable or disable a user-installed MicroLink package. Enabling starts its Node.js backend; its declared Renderer panels and MCP tools become available. Built-in Browser and Terminal cannot be disabled.", z.object({ plugin_id: pluginId, enabled: z.boolean() }), ({ plugin_id, enabled }) => this.catalog.setEnabled(plugin_id, enabled));
    register("microlink_plugin_remove", "Stop and permanently remove a user-installed MicroLink package, including its backend, renderer, Skills, and MCP tools. Built-in Browser and Terminal cannot be removed.", z.object({ plugin_id: pluginId }), ({ plugin_id }) => this.catalog.remove(plugin_id));
    return tools;
  }
}
