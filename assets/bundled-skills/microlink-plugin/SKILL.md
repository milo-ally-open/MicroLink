---
name: MicroLink Plugin
description: Build, extend, and maintain hot-reloaded MicroLink Node.js package plugins with panels, Skills, MCP tools, services, and events.
microlink-mcp-group: microlink-plugin
---

# MicroLink Plugin

Use this Skill when the user asks to create, modify, debug, or remove a MicroLink plugin. A plugin is an ordinary Node.js package with MicroLink metadata in `package.json`. It may contribute a human-facing right-side panel, Agent Skills, MCP tools, services, and events. MicroLink discovers plugins in the global user plugin directory and reloads a changed package while the app is running.

Read the [MicroLink Plugin MCP tool guide](./mcp-tools.md) for the catalog and lifecycle tool schemas.

Use the matching MicroLink Plugin MCP group to inspect and manage the installed plugin catalog. Create packages disabled, edit their files with the available file tools, review the package before enabling it, and use the MCP lifecycle tools to enable, disable, update descriptive metadata, or remove packages. The MCP tools do not replace this Skill's package-authoring guidance.

## Runtime and lifecycle model

- Plugins are executable software. Once discovered and enabled, MicroLink starts the package's Node.js entry point immediately in a child Node process that inherits the current user's operating-system permissions. The process can read and write files, access the network, start child processes, and use any other permission the current user has. Never describe this execution as sandboxed or safe by default.
- The HTML panel runs separately in a sandboxed iframe without Node or Electron APIs. A panel can call only plugin actions explicitly registered by its own Node package, and can ask the host to open an HTTPS URL.
- Each package owns its lifecycle. When it starts, MicroLink calls `activate(api)`. When disabled, changed, removed, or shut down, MicroLink terminates it after a short graceful cleanup window. Return a disposer or call `api.effect(dispose)` for timers, file watchers, sockets, servers, and other external resources.
- Keep startup and cleanup repeatable. Do not rely on process-global state surviving a reload. Do not start background work before `activate` runs.
- Plugin code and its UI are user-controlled code. Do not execute package changes you do not intend to trust. Editing a package is sufficient to cause it to restart when enabled.

## Global plugin location and package format

The global package directory is provided to Agents as the `plugins` folder in the MicroLink Plugin workspace. Each plugin uses a stable lowercase package folder name matching its `microlink.id`, for example `<plugins>/weather-dashboard/`. Do not create plugin files under the repository's `.microlink` directory.

Create a `package.json` with a Node package name, version, entry point, and `microlink` metadata:

```json
{
  "name": "@milo/weather-dashboard",
  "version": "0.1.0",
  "type": "module",
  "main": "index.mjs",
  "dependencies": {},
  "microlink": {
    "apiVersion": 1,
    "id": "weather-dashboard",
    "name": "Weather dashboard",
    "description": "A short explanation of this plugin.",
    "icon": "globe",
    "panels": [
      {
        "id": "dashboard",
        "title": "Weather",
        "description": "Local forecast and saved locations.",
        "icon": "globe",
        "entry": "ui/index.html"
      }
    ],
    "skillsDirectory": "skills",
    "mcpGroups": [
      {
        "id": "forecast",
        "name": "Forecast",
        "description": "Look up and save forecasts.",
        "toolIds": ["weather-search", "weather-save-location"]
      }
    ],
    "dependencies": []
  }
}
```

Rules:

1. The folder name and `microlink.id` must match. IDs contain lowercase letters, digits, and hyphens and start with a letter or digit. Panel IDs, action IDs, service IDs, method IDs, and MCP tool IDs follow the same pattern.
2. `main` must be a regular file inside the package. Each panel `entry` must also remain inside the package. Avoid symlinks for the package entry, panel files, and Skill roots.
3. `icon` supports `puzzle`, `globe`, `folder`, `terminal`, `sparkles`, and `file`. Browser and Terminal are ordinary user-level packages; their host adapter is only available to the matching package ID (`browser` or `terminal`). They can be enabled, edited, removed, and restored from Settings.
4. `dependencies` lists other plugin IDs whose services this package injects. Keep the dependency graph acyclic. MicroLink starts dependencies first and restarts dependents when a dependency changes.
5. Add npm dependencies to this package and install them from this package directory. Keep package manifests and lockfiles local to this package. The Node runtime resolves imports from the package's own `node_modules`.
6. Do not edit another plugin's package or files unless the user explicitly asks for that plugin to change.

## Plugin entry and API

`main` exports `activate(api)` (or a default function). The function may be async and may return a cleanup function:

```js
export async function activate(api) {
  const timer = setInterval(() => api.emit("weather:refresh", { at: Date.now() }), 60_000);
  api.effect(() => clearInterval(timer));

  api.registerAction("refresh", async (input, context) => {
    context.signal.throwIfAborted();
    return { refreshed: true, input };
  });

  api.registerTool({
    id: "weather-search",
    name: "Search forecast",
    description: "Retrieve a forecast for a location.",
    inputSchema: {
      type: "object",
      properties: { location: { type: "string", description: "City or place name." } },
      required: ["location"],
      additionalProperties: false
    }
  }, async (input, context) => {
    context.signal.throwIfAborted();
    return { location: input.location, forecast: "..." };
  });

  return async () => {
    // Close resources not already registered with api.effect().
  };
}
```

The current API surface is:

- `api.pluginId`: this package's ID.
- `api.log(level, message)`: send a bounded `info`, `warn`, or `error` message to the host log.
- `api.registerTool(definition, handler)`: publish a named MCP tool with a JSON Schema and a handler. The handler receives `(input, { pluginId, signal })`. Return JSON-serializable results and throw useful errors for failures.
- `api.registerAction(actionId, handler)`: expose an action to this plugin's own UI. Its handler receives `(input, { pluginId, signal })`.
- `api.provide(serviceId, methods)`: publish named async methods for dependent plugins. Method handlers receive `(args, { pluginId, signal })`.
- `api.inject(pluginId, serviceId)`: obtain an async proxy for a declared dependency's service methods.
- `api.on(eventName, handler)` and `api.emit(eventName, payload)`: exchange named application/plugin events. Use namespaced event names such as `weather:refresh` and version event payloads when changing their shape.
- `api.effect(disposer)`: register a cleanup function. Cleanups run in reverse registration order when the package unloads.

Keep MCP tool schemas precise, bounded, and explicit. Validate external data in the plugin. Return JSON values rather than class instances, streams, or large binary data. Never register a tool whose ID or behavior does not match its description.

## Human-facing panel

Panels are arbitrary web UIs built by the package author, not a small list of host-rendered blocks. Keep all UI files under the package, for example `ui/index.html`, `ui/app.js`, and `ui/style.css`. The host loads the entry over `microlink-plugin://<plugin-id>/<relative-path>` and serves package assets from the same origin. The iframe has scripts and forms but no Node integration or same-origin privilege.

To call a registered action from the panel, post a message to the parent and handle the matching response:

```js
const requestId = crypto.randomUUID();
window.parent.postMessage({
  channel: "microlink-plugin",
  type: "invoke-action",
  id: requestId,
  actionId: "refresh",
  input: { location: "Tokyo" }
}, "*");

window.addEventListener("message", (event) => {
  const message = event.data;
  if (message?.channel !== "microlink-plugin" || message.id !== requestId) return;
  if (message.ok) console.log(message.result);
  else console.error(message.error);
});
```

To ask MicroLink to open a link in the system browser, use `type: "open-external"` and provide an HTTPS URL. The host checks the message came from this plugin's iframe and rejects non-HTTPS schemes. Never ask a plugin panel to access Electron IPC or parent DOM.

## Agent Skills and MCP groups

Put standard Skills under `<plugin>/skills/<skill-id>/SKILL.md`. A plugin can own several Skills. Keep each Skill focused and include step-by-step usage guidance, the associated tool names, input constraints, permission expectations, error handling, and interpretation of results.

Use YAML front matter with a `name` and concise `description`; associate the Skill with one MCP group by adding `microlink-mcp-group: <plugin-id>/<group-id>`. For example:

```yaml
---
name: Weather research
description: Search forecasts and save locations with the Weather dashboard tools.
microlink-mcp-group: weather-dashboard/forecast
---
```

Declare the matching `mcpGroups` entry in package metadata. `toolIds` list tools registered by the plugin package; they are stable IDs, not display names. Keep the Skill's guidance and the tools in its group aligned. A group organizes a Skill and MCP tools together; do not use it to hide unrelated tools from other Harnesses. MicroLink exposes the enabled plugins' registered MCP tools to compatible ACP sessions and lets the Harness display their calls in the ordinary activity timeline. Plugin Skills follow the existing `@Agent` then `$Skill` selection flow and remain explicitly selected by the user.

Core built-in MicroLink skills such as Plan, Execute, and Remote are separate from custom plugin Skills. Do not move or rename them while creating a plugin unless the user requests it.

## Services, dependencies, and events

Use `provide` and `inject` for direct service calls between plugins. Declare every provider in the consumer's `microlink.dependencies`. A provider should expose a small, documented API; check unavailable errors and cancellation. Use events for notifications and broadcasts, not as hidden RPC. Prefix event names and avoid assuming listener order. All registrations, listeners, and effects must be disposed on unload so reloads do not duplicate handlers.

## Development and verification workflow

1. Inspect the existing package directory and its current `package.json`, entry, Skills, UI, and lockfile. Confirm which existing plugin the user intends to change.
2. Make only the requested package changes. Keep code and panel assets in the plugin folder, and avoid editing MicroLink host source unless the user asked to implement a host capability.
3. Ensure `package.json` has the expected `name`, `version`, `type`, `main`, and `microlink` metadata. Run the package's tests or a focused startup check when requested.
4. Save a valid manifest/package file before expecting hot reload. Confirm Settings shows the package as running, then open its panel and verify its action and MCP tool call.
5. If the plugin is stopped, enable it in Settings. If a plugin reports an error, read the host error and correct its package; do not silently claim it is loaded.
6. If dependencies changed, install them inside that plugin folder and verify the host runtime can import them.

When asked to remove a plugin, stop/disable it first if needed, then delete only its own package folder. Preserve other packages and global MicroLink settings.
