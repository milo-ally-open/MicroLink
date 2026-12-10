# Vibe Studio Plugin MCP tools

Select this Skill only with the existing `@Agent` then `$Vibe Studio Plugin` flow. Its MCP group is `vibe-studio-plugin`; it manages the user's global plugin catalog independently of Harness. Package MCP groups are different: each plugin backend registers its own domain tools, and package Skills reference those groups.

## Catalog tools

- `vibe-studio_plugin_list`: list built-in and user packages, including enabled/runtime status, Renderer modules, panels, MCP tools, and Skills.
- `vibe-studio_plugin_get`: inspect one package manifest, `renderer.entry`, panel registrations, backend MCP tools, Skills, logs, and runtime status by `plugin_id`.
- `vibe-studio_plugin_create`: create and immediately start a minimal Node.js package using `plugin_id`, `name`, and `description`. It contains `package.json`, a small optional `index.mjs` lifecycle adapter, and a README. It does not force a panel, MCP tool, or Skill; add only the integrations the software needs. Subsequent package changes hot-reload.
- `vibe-studio_plugin_update`: update only a package's display `name` and/or `description`. Edit source, Renderer, Skill, and MCP group files in the package directory exposed by the Vibe Studio Plugin workspace/file tools.
- `vibe-studio_plugin_set_enabled`: start or stop a user package. Starting executes its Node backend with the current user's OS permissions. Do not enable a new package without authorization.
- `vibe-studio_plugin_remove`: permanently delete a user package and its files. Confirm the exact ID and intended removal. Built-in Browser and Terminal cannot be disabled or removed.

## Standard authoring sequence

1. List the catalog and check for an existing package before choosing an ID.
2. Create the minimal Node package with `vibe-studio_plugin_create`. It starts immediately; create the backend and optional Renderer structure that fits the software rather than assuming the scaffold already contains a fixed UI.
3. Implement domain rules and durable data in the backend. Expose Renderer operations through `api.registerAction`. Expose Agent operations through `api.registerTool` with a precise JSON Schema.
   When a package should navigate Vibe Studio's built-in Browser, declare the narrow HTTPS origin list in `vibestudio.browserOrigins` and call `api.openBrowser(url)` from its backend. The host validates the origin and opens a visible Browser tab; it does not expose the tab's DOM or cookies to the plugin.
4. For shell-integrated UI, add `vibestudio.renderer.entry` as a self-contained ESM bundle exporting synchronous `activate(api)`. Register each package panel with `api.registerPanel(panelId, mount)`. Register arbitrary human UI controls at `inspector.start` or `composer.actions`. Use `api.createBrowserView(container, url)` for an embedded browser; it accepts HTTP(S) pages and uses host-enforced WebView preferences. `api.openBrowser(url)` opens the separate built-in Browser tab.
5. Before editing in-app UI markup or CSS, read `references/renderer-template.md` from this Skill package. Follow its type scale, tokens, surfaces, controls, spacing, responsive behavior, and status patterns. Keep component/layout rules the same in light and dark modes; semantic tokens adapt color. Do not invent a separate plugin style.
6. Renderer modules do not get Node/Electron APIs or direct IPC. Use `api.invokeAction()` for their own backend and `api.openExternal()` for HTTPS external navigation. Return a disposer that removes listeners and timers. Legacy `panels[].entry` HTML is still supported in an isolated iframe with the older postMessage action bridge.
7. For each Agent-facing group, keep `mcpGroups[].toolIds`, backend registration IDs, and one focused Skill's `vibe-studio-mcp-group` association exactly aligned. Document tool inputs, operation order, safety, errors, and result interpretation.
8. Use the package directory surfaced by Vibe Studio Plugin workspace/file tools. Do not guess installation paths or create a second copy under the project.
9. Validate package JSON, Renderer bundle/panel IDs, backend syntax, Skill front matter, tool/group parity, and reload behavior. Exercise each Renderer action and changed MCP operation.
10. Call `vibestudio_plugin_refresh` to synchronize immediately. Confirm the UI contribution reloaded and new tools appear and work in the current Agent session, then use `vibe-studio_plugin_get` to verify runtime status. Review backend source and dependencies before reporting ready.

## Lifecycle safety

Enabling executes package code as the current user. Before enablement, review the complete backend and its dependencies. When removing a package, check the target ID because deletion is permanent. Never treat a successful create/update result as proof that the package starts; confirm the catalog runtime status after activation.
