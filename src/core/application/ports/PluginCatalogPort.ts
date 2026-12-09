import type { PluginCatalogSnapshot } from "../../../shared/contracts/plugins";

export interface PluginCatalogPort {
  getSnapshot(): PluginCatalogSnapshot;
  subscribe(listener: (snapshot: PluginCatalogSnapshot) => void): () => void;
  setEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot>;
  removePlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  installBundledPlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  getDirectory(): string;
}
