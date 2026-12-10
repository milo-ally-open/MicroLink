# @vibestudio/plugin-cordis

Optional Cordis adapter for a Vibe Studio plugin package.

```js
import { activateCordis } from "@vibestudio/plugin-cordis";

export function activate(api) {
  return activateCordis(api, (ctx) => {
    ctx.on("ready", () => api.log("info", "Cordis context is ready"));
  });
}
```

Install `@cordisjs/core` as a peer dependency in the plugin package. The adapter runs in the plugin's existing isolated Node.js process and attaches Cordis context disposal to Vibe Studio's package unload. Cordis context APIs remain available for services, events, and nested plugin fibers; Vibe Studio integrations are exposed as `ctx.vibeStudio`.
