# @vibestudio/plugin-cordis

Optional Cordis lifecycle adapter for Vibe Studio plugins. The plugin remains a normal Node.js package and runs in Vibe Studio's per-plugin Node child process. Cordis adds disposable context scopes; it does not replace the Vibe Studio package contract.

Install `cordis` and this package in the plugin's own `package.json`:

```json
{
  "dependencies": {
    "@vibestudio/plugin-cordis": "^0.1.0",
    "cordis": "^3.18.1"
  }
}
```

Use `defineCordisPlugin()` as the Vibe Studio entry point. The `ctx.vibeStudio` property exposes the host API, and cleanup returned by the Cordis plugin is registered as a Cordis effect. Vibe Studio's `api.effect()` disposes the Cordis context when the package is disabled, removed, or reloaded.

```js
import { defineCordisPlugin } from "@vibestudio/plugin-cordis";

export const activate = defineCordisPlugin((ctx) => {
  const host = ctx.vibeStudio;
  host.log("info", "Cordis plugin started");
  host.registerAction("refresh", async () => ({ ok: true }));
  return () => host.log("info", "Cordis plugin disposed");
});
```

The package only adapts lifecycle. MCP tools, GUI panels, skills, services, and permissions continue to use the documented Vibe Studio APIs and manifest. Node.js packages retain the current user's operating-system permissions.
