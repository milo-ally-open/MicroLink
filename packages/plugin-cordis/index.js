/**
 * Adapts a Cordis plugin function to Vibe Studio's isolated Node package API.
 * Vibe Studio remains responsible for process isolation, package watching,
 * MCP registration, panel hosting, and reload transactions.
 */
export function defineCordisPlugin(apply) {
  if (typeof apply !== "function") throw new TypeError("defineCordisPlugin expects a Cordis plugin function.");

  return async function activateVibeStudioPlugin(api) {
    if (!api || typeof api.effect !== "function") throw new TypeError("A Vibe Studio plugin API is required.");
    const { Context } = await import("cordis");
    const ctx = new Context();
    ctx.vibeStudio = api;
    ctx.plugin(async (pluginContext) => {
      const dispose = await apply(pluginContext);
      if (typeof dispose === "function") pluginContext.effect(() => dispose);
    });
    await ctx.start();
    api.effect(() => ctx.stop());
    return ctx;
  };
}
