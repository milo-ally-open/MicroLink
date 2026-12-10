import type { Context } from "cordis";

export interface VibeStudioPluginApi {
  readonly pluginId: string;
  log(level: "info" | "warn" | "error", message: string): void;
  registerAction(actionId: string, handler: (input: unknown, context: { pluginId: string; signal: AbortSignal }) => unknown | Promise<unknown>): void;
  registerTool(definition: Record<string, unknown>, handler: (input: unknown, context: { pluginId: string; signal: AbortSignal }) => unknown | Promise<unknown>): void;
  openBrowser(url: string): Promise<unknown>;
  provide(serviceId: string, methods: Record<string, (...args: unknown[]) => unknown | Promise<unknown>>): void;
  inject(pluginId: string, serviceId: string): Record<string, (...args: unknown[]) => Promise<unknown>>;
  on(eventName: string, handler: (payload: unknown) => void): void;
  emit(eventName: string, payload: unknown): void;
  effect(disposer: () => void | Promise<void>): void;
}

export type CordisPlugin = (ctx: Context) => void | (() => void) | Promise<void | (() => void)>;

declare module "cordis" {
  interface Context {
    vibeStudio: VibeStudioPluginApi;
  }
}

/** Wrap a Cordis-style plugin function as Vibe Studio's `activate(api)` entry point. */
export declare function defineCordisPlugin(apply: CordisPlugin): (api: VibeStudioPluginApi) => Promise<Context>;
