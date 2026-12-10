# Vibe Studio Plugin MCP tools

Select this Skill only with the existing `@Agent` then `$Vibe Studio Plugin` flow. Its MCP group is `vibe-studio-plugin`; it manages the user's global plugin catalog independently of Harness. Package MCP groups are different: each plugin backend registers its own domain tools, and package Skills reference those groups.

## Catalog tools

- `vibe-studio_plugin_list`: list built-in and user packages, including enabled/runtime status and declared panels/tools.
- `vibe-studio_plugin_get`: read one package descriptor and current runtime status by `plugin_id`.
- `vibe-studio_plugin_create`: create and immediately start a minimal Node.js package using `plugin_id`, `name`, and `description`. It contains `package.json`, a small optional `index.mjs` lifecycle adapter, and a README. It does not force a panel, MCP tool, or Skill; add only the integrations the software needs. Subsequent package changes hot-reload.
- `vibe-studio_plugin_update`: update only a package's display `name` and/or `description`. Edit source, Renderer, Skill, and MCP group files in the package directory exposed by the Vibe Studio Plugin workspace/file tools.
- `vibe-studio_plugin_set_enabled`: start or stop a user package. Starting executes its Node backend with the current user's OS permissions. Do not enable a new package without authorization.
- `vibe-studio_plugin_remove`: permanently delete a user package and its files. Confirm the exact ID and intended removal. Built-in Browser and Terminal cannot be disabled or removed.

## Standard authoring sequence

1. List the catalog and check for an existing package before choosing an ID.
2. Create the scaffold with `vibe-studio_plugin_create`. It starts immediately and already has separate backend and Renderer entry points; extend those files instead of replacing the architecture with a single static mock page.
3. Implement domain rules and data access in the backend. Expose Renderer operations through `api.registerAction`. Expose Agent operations through `api.registerTool` with a precise JSON Schema.
   When a package should navigate Vibe Studio's built-in Browser, declare the narrow HTTPS origin list in `vibestudio.browserOrigins` and call `api.openBrowser(url)` from its backend. The host validates the origin and opens a visible Browser tab; it does not expose the tab's DOM or cookies to the plugin.
4. Before editing Renderer markup or CSS, read `references/renderer-template.md` from the Vibe Studio Plugin Skill package. Follow its type scale, neutral tokens, surfaces, controls, spacing, responsive behavior, and status patterns. Keep the same layout and component rules in light and dark modes; only semantic tokens adapt colors. Do not invent a separate plugin style.
5. Keep every panel's `entry` in the package and update the panel UI to use the action bridge. Never add Node/Electron APIs or direct IPC to Renderer code.
6. For each Agent-facing group, keep `mcpGroups[].toolIds`, backend registration IDs, and one focused Skill's `vibe-studio-mcp-group` association exactly aligned. Document tool inputs, order, safety, error handling, and result interpretation in the Skill.
7. Use the package directory surfaced by the Vibe Studio Plugin workspace/file tools. Do not guess installation paths or create a second copy under the project.
8. Validate package JSON, panel entry, backend syntax, Skill front matter, tool/group parity, and reload behavior. Exercise one Renderer action and each changed MCP tool.
9. Confirm the scaffold starts and hot-reloads with `vibe-studio_plugin_get`. Review backend source and dependencies before reporting the package ready.

## Lifecycle safety

Enabling executes package code as the current user. Before enablement, review the complete backend and its dependencies. When removing a package, check the target ID because deletion is permanent. Never treat a successful create/update result as proof that the package starts; confirm the catalog runtime status after activation.
