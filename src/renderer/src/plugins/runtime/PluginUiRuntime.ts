import type { PluginCatalogSnapshot, PluginDescriptor } from "@shared/contracts/plugins";

export type PluginUiSlotName = "inspector.start" | "composer.actions";
export type PluginUiMount = (root: HTMLElement, api: PluginUiHostApi) => void | (() => void);

export interface PluginUiHostApi {
  pluginId: string;
  invokeAction(actionId: string, input?: unknown): Promise<unknown>;
  openExternal(url: string): Promise<void>;
  createBrowserView(container: HTMLElement, url: string): HTMLElement;
}

export interface PluginRendererModuleApi extends PluginUiHostApi {
  registerPanel(panelId: string, mount: PluginUiMount): () => void;
  registerContribution(slot: PluginUiSlotName, contributionId: string, mount: PluginUiMount): () => void;
}

interface MountedModule {
  revision: number;
  dispose: () => void;
  panels: Map<string, PluginUiMount>;
  contributions: Map<string, { slot: PluginUiSlotName; mount: PluginUiMount }>;
}

export interface PluginUiRegistration {
  key: string;
  plugin: PluginDescriptor;
  mount: PluginUiMount;
}

type ImportModule = (url: string) => Promise<unknown>;

/** Loads optional user package ESM modules and owns their activation/cleanup lifecycle. */
export class PluginUiRuntime {
  private modules = new Map<string, MountedModule>();
  private failedRevisions = new Map<string, number>();
  private loadErrors = new Map<string, string>();
  private listeners = new Set<() => void>();
  private version = 0;
  private generation = 0;
  private syncing = Promise.resolve();

  private readonly importModule: ImportModule;

  constructor(importModule: ImportModule = (url) => import(/* @vite-ignore */ url)) { this.importModule = importModule; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getVersion = (): number => this.version;

  sync(snapshot: PluginCatalogSnapshot): Promise<void> {
    const generation = ++this.generation;
    const task = this.syncing.then(async () => {
      const enabled = new Map(snapshot.plugins.filter((plugin) => plugin.enabled && plugin.status === "running" && plugin.renderer).map((plugin) => [plugin.id, plugin]));
      for (const [pluginId, active] of this.modules) {
        if (!enabled.has(pluginId)) {
          try { active.dispose(); } catch (error) { console.error(`Could not dispose ${pluginId} Renderer module:`, error); }
          this.modules.delete(pluginId);
          this.failedRevisions.delete(pluginId);
          this.loadErrors.delete(pluginId);
        }
      }
      for (const pluginId of this.loadErrors.keys()) if (!enabled.has(pluginId)) { this.loadErrors.delete(pluginId); this.failedRevisions.delete(pluginId); }
      for (const [pluginId, plugin] of enabled) {
        const revision = plugin.rendererRevision ?? snapshot.revision;
        const current = this.modules.get(pluginId);
        if (generation !== this.generation || current?.revision === revision || this.failedRevisions.get(pluginId) === revision) continue;
        const moduleUrl = `vibestudio-plugin://${pluginId}/${plugin.renderer!.entry.split("/").map(encodeURIComponent).join("/")}?v=${revision}`;
        const entry: MountedModule = { revision, dispose: () => {}, panels: new Map(), contributions: new Map() };
        let loaded: { activate?: (api: PluginRendererModuleApi) => void | (() => void); default?: (api: PluginRendererModuleApi) => void | (() => void) };
        try {
          loaded = await this.importModule(moduleUrl) as typeof loaded;
        } catch (error) {
          this.recordLoadError(pluginId, revision, current, error, generation);
          continue;
        }
        const activate = typeof loaded?.activate === "function" ? loaded.activate : loaded?.default;
        if (typeof activate !== "function") {
          this.recordLoadError(pluginId, revision, current, new Error(`Renderer module for '${pluginId}' must export activate(api).`), generation);
          continue;
        }
        const api: PluginRendererModuleApi = {
          ...this.createHostApi(pluginId),
          registerPanel: (panelId, mount) => {
            if (typeof mount !== "function") throw new Error(`Panel '${panelId}' in ${pluginId} must provide a mount function.`);
            return register(entry.panels, panelId, mount, plugin.panels.some((panel) => panel.id === panelId), `Unknown panel '${panelId}' in ${pluginId}.`);
          },
          registerContribution: (slot, contributionId, mount) => {
            if (slot !== "inspector.start" && slot !== "composer.actions") throw new Error(`Unsupported UI slot '${String(slot)}'.`);
            if (typeof mount !== "function") throw new Error(`Contribution '${contributionId}' in ${pluginId} must provide a mount function.`);
            return register(entry.contributions, `${slot}/${contributionId}`, { slot, mount }, true, `Contribution '${contributionId}' is already registered in ${pluginId}.`);
          },
        };
        try {
          const result = activate(api);
          if (result && typeof (result as unknown as Promise<unknown>).then === "function") throw new Error("Renderer activate(api) must be synchronous and return a disposer, not a Promise.");
          const dispose = typeof result === "function" ? result : undefined;
          entry.dispose = () => {
            dispose?.();
            entry.panels.clear();
            entry.contributions.clear();
          };
          if (generation === this.generation) {
            try { current?.dispose(); } catch (error) { console.error(`Could not dispose ${pluginId} Renderer module:`, error); }
            this.modules.set(pluginId, entry);
            this.failedRevisions.delete(pluginId);
            this.loadErrors.delete(pluginId);
          } else entry.dispose();
        } catch (error) {
          entry.dispose();
          this.recordLoadError(pluginId, revision, current, error, generation);
        }
      }
      this.notify();
    });
    this.syncing = task.catch((error) => console.error("Plugin Renderer synchronization failed:", error));
    return task;
  }

  getPanel(pluginId: string, panelId: string): PluginUiMount | undefined { return this.modules.get(pluginId)?.panels.get(panelId); }
  getError(pluginId: string): string | undefined { return this.loadErrors.get(pluginId); }

  createHostApi(pluginId: string): PluginUiHostApi {
    return {
      pluginId,
      invokeAction: (actionId, input) => window.vibestudio.invokePluginAction(pluginId, actionId, input),
      openExternal: async (value) => {
        const url = new URL(value);
        if (url.protocol !== "https:") throw new Error("Only HTTPS links can be opened.");
        await window.vibestudio.openExternal(url.href);
      },
      createBrowserView: (container, value) => {
        const url = new URL(value);
        if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Embedded browser views require an HTTP or HTTPS URL.");
        const view = document.createElement("webview");
        view.setAttribute("src", url.href);
        Object.assign(view.style, { display: "flex", width: "100%", height: "100%", minHeight: "240px", border: "0", flex: "1" });
        container.append(view);
        return view;
      }
    };
  }

  getContributions(slot: PluginUiSlotName, plugins: PluginDescriptor[]): PluginUiRegistration[] {
    const active = new Map(plugins.filter((plugin) => plugin.enabled && plugin.status === "running").map((plugin) => [plugin.id, plugin]));
    const result: PluginUiRegistration[] = [];
    for (const [pluginId, module] of this.modules) {
      const plugin = active.get(pluginId);
      if (!plugin) continue;
      for (const [key, contribution] of module.contributions) if (contribution.slot === slot) result.push({ key: `${pluginId}/${key}`, plugin, mount: contribution.mount });
    }
    return result;
  }

  private notify(): void { this.version += 1; for (const listener of this.listeners) listener(); }

  private recordLoadError(pluginId: string, revision: number, current: MountedModule | undefined, error: unknown, generation: number): void {
    if (generation !== this.generation) return;
    this.failedRevisions.set(pluginId, revision);
    const message = error instanceof Error ? error.message : String(error);
    this.loadErrors.set(pluginId, current ? `Renderer update failed; the previous UI is still active. ${message}` : message);
  }
}

function register<T>(map: Map<string, T>, id: string, value: T, allowed: boolean, error: string): () => void {
  if (!allowed || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id.split("/").at(-1) ?? "") || map.has(id)) throw new Error(error);
  map.set(id, value);
  return () => { if (map.get(id) === value) map.delete(id); };
}

export const pluginUiRuntime = new PluginUiRuntime();
