import { Context } from "@cordisjs/core";

/**
 * Build one Cordis application context inside the calling plugin package.
 * Vibe Studio still supervises the Node.js process and owns package lifecycle.
 */
export function createVibeStudioContext(api, options) {
  const context = new Context(options);
  Object.defineProperty(context, "vibeStudio", { value: api, enumerable: true });
  let disposed = false;
  api.effect(async () => {
    if (disposed) return;
    disposed = true;
    await context.lifecycle.stop();
    context.scope.dispose();
  });
  return context;
}

/** Activate a Cordis plugin tree and tie its disposal to Vibe Studio's unload. */
export async function activateCordis(api, plugin, config) {
  const context = createVibeStudioContext(api);
  try {
    context.plugin(plugin, config).start();
    await context.lifecycle.start();
    return context;
  } catch (error) {
    await context.lifecycle.stop();
    context.scope.dispose();
    throw error;
  }
}
