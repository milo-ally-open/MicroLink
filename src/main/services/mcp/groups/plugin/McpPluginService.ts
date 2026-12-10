import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";

export interface PluginCatalogMcpPort {
  list(): Promise<unknown> | unknown;
  get(pluginId: string): Promise<unknown> | unknown;
  create(input: { id: string; name: string; description: string }): Promise<unknown>;
  update(input: { id: string; name?: string; description?: string }): Promise<unknown>;
  setEnabled(pluginId: string, enabled: boolean): Promise<unknown>;
  refresh(pluginId: string): Promise<unknown>;
  remove(pluginId: string): Promise<unknown>;
}

const pluginId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(400);

/** Agent-facing catalog and lifecycle operations for user-level VibeStudio packages. */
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
    register("vibestudio_plugin_list", "List user-installed and built-in VibeStudio packages with enabled/runtime status, declared panels, hot-loaded Renderer entry modules, MCP tools, and Skills. Renderer modules can register UI in inspector.start and composer.actions; built-in Browser and Terminal are immutable.", z.object({}), () => this.catalog.list());
    register("vibestudio_plugin_get", "Inspect one package manifest and runtime state, including renderer.entry, panels, backend MCP tools, Skills, and package logs. A renderer entry is dynamically imported into the shell Renderer and may register panels or supported shell contributions.", z.object({ plugin_id: pluginId }), ({ plugin_id }) => this.catalog.get(plugin_id));
    register("vibestudio_plugin_create", "Create and immediately start an open-ended Node.js package with an optional lifecycle adapter. Build any Node.js application, source tree, process model, and npm dependency set. For human UI, optionally declare vibestudio.renderer.entry as a bundled ESM module and register a panel or shell contribution; legacy sandboxed HTML panels remain supported. Agent-facing MCP tools and Skills are independent optional integrations. Package changes hot-reload.", z.object({ plugin_id: pluginId, name, description }), ({ plugin_id, name: pluginName, description: pluginDescription }) => this.catalog.create({ id: plugin_id, name: pluginName, description: pluginDescription }));
    register("vibestudio_plugin_update", "Update only the display name or description in a user-installed package manifest. For application source, renderer modules, panels, MCP tools, Skills, or group membership, edit the package files and keep manifest paths, Skill instructions, and registered tool IDs aligned.", z.object({ plugin_id: pluginId, name: name.optional(), description: description.optional() }).refine((value) => value.name !== undefined || value.description !== undefined, "Provide a name or description to update."), ({ plugin_id, ...updates }) => this.catalog.update({ id: plugin_id, ...updates }));
    register("vibestudio_plugin_refresh", "Immediately reload one changed package: restart its Node.js backend, refresh its dynamically imported Renderer module and shell UI contributions, and synchronize its Skills/MCP tools. Other packages are left running.", z.object({ plugin_id: pluginId }), ({ plugin_id }) => this.catalog.refresh(plugin_id));
    register("vibestudio_plugin_set_enabled", "Enable or disable a user-installed package. Enabling starts its Node.js backend and loads its ESM Renderer module, panel registrations, and MCP tools; disabling disposes Renderer contributions and removes tools/Skills. Built-in Browser and Terminal cannot be disabled.", z.object({ plugin_id: pluginId, enabled: z.boolean() }), ({ plugin_id, enabled }) => this.catalog.setEnabled(plugin_id, enabled));
    register("vibestudio_plugin_remove", "Stop and permanently remove a user-installed VibeStudio package, including its backend, renderer, Skills, and MCP tools. Built-in Browser and Terminal cannot be removed.", z.object({ plugin_id: pluginId }), ({ plugin_id }) => this.catalog.remove(plugin_id));
    return tools;
  }
}
