import type { Context, Plugin } from "@cordisjs/core";

export interface VibeStudioPluginApi {
  readonly pluginId: string;
  log(level: "info" | "warn" | "error", message: string): void;
  registerAction(actionId: string, handler: (input: unknown, context: { pluginId: string; signal: AbortSignal }) => unknown | Promise<unknown>): void;
  registerTool(definition: { id: string; name: string; description: string; inputSchema: Record<string, unknown> }, handler: (input: unknown, context: { pluginId: string; signal: AbortSignal }) => unknown | Promise<unknown>): void;
  openBrowser(url: string): Promise<void>;
  provide(serviceId: string, methods: Record<string, (...args: unknown[]) => unknown>): void;
  inject(pluginId: string, serviceId: string): Record<string, (...args: unknown[]) => Promise<unknown>>;
  on(eventName: string, handler: (payload: unknown) => void): void;
  emit(eventName: string, payload: unknown): void;
  effect(disposer: () => void | Promise<void>): void;
}

export type VibeStudioCordisContext = Context & { vibeStudio: VibeStudioPluginApi };
export declare function createVibeStudioContext(api: VibeStudioPluginApi, options?: Record<string, unknown>): VibeStudioCordisContext;
export declare function activateCordis(api: VibeStudioPluginApi, plugin: Plugin, config?: unknown): Promise<VibeStudioCordisContext>;
