import { cp, lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { watch, type FSWatcher } from "chokidar";
import type { PluginCatalogSnapshot, PluginDescriptor, PluginManifest } from "../../../shared/contracts/plugins.ts";
import { bundledPluginRoot, listPluginDirectories, parseStoredPluginSettings, pluginDescriptor, readPluginManifest, resolvePluginRelativePath } from "./pluginManifest.ts";
import type { PluginRuntimeService } from "./PluginRuntimeService";

export class PluginCatalogService {
  readonly directory: string;
  private readonly settingsFile: string;
  private watcher: FSWatcher | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private settings = parseStoredPluginSettings(null);
  private manifests = new Map<string, PluginManifest>();
  private pluginRoots = new Map<string, string>();
  private errors = new Map<string, string>();
  private listeners = new Set<(snapshot: PluginCatalogSnapshot) => void>();
  private revision = 0;
  private snapshot: PluginCatalogSnapshot = { revision: 0, plugins: [] };
  private refreshQueue: Promise<void> = Promise.resolve();
  private dirtyPluginIds = new Set<string>();
  private readonly userDataPath: string;
  private readonly builtInDirectory: string;
  private readonly runtime?: PluginRuntimeService;
  private runtimeErrors = new Map<string, string>();
  private stopRuntimeSubscription: (() => void) | null = null;

  constructor(userDataPath: string, builtInDirectory = bundledPluginRoot(), runtime?: PluginRuntimeService) {
    this.userDataPath = userDataPath;
    this.builtInDirectory = builtInDirectory;
    this.runtime = runtime;
    this.directory = path.join(userDataPath, "plugins");
    this.settingsFile = path.join(userDataPath, "plugins.json");
  }

  async initialize(): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const pluginRootInfo = await lstat(this.directory);
    if (!pluginRootInfo.isDirectory() || pluginRootInfo.isSymbolicLink()) throw new Error("The MicroLink plugin development directory must be a regular directory.");
    this.settings = parseStoredPluginSettings(await readFile(this.settingsFile, "utf8").then((text) => JSON.parse(text)).catch(() => null));
    this.stopRuntimeSubscription = this.runtime?.subscribe((event) => { if (event.type === "changed") this.publish(); }) ?? null;
    await this.installBundledDefaultsOnce();
    await this.refresh(true);
    this.watcher = watch(this.directory, {
      ignoreInitial: true,
      depth: 10,
      awaitWriteFinish: { stabilityThreshold: 180, pollInterval: 50 },
      ignored: (filePath, stats) => Boolean(stats?.isSymbolicLink()) || path.basename(filePath).startsWith(".") || filePath.split(path.sep).includes("node_modules")
    });
    this.watcher.on("all", (_event, filePath) => this.scheduleRefresh(filePath));
    this.watcher.on("error", (error) => console.error("Plugin directory watcher failed:", error));
    await new Promise<void>((resolve, reject) => {
      this.watcher?.once("ready", resolve);
      this.watcher?.once("error", reject);
    });
  }

  getSnapshot(): PluginCatalogSnapshot { return this.snapshot; }
  getDirectory(): string { return this.directory; }
  getPluginDirectory(pluginId: string): string | null { return this.pluginRoots.get(pluginId) ?? null; }
  subscribe(listener: (snapshot: PluginCatalogSnapshot) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }

  async invokeAction(pluginId: string, actionId: string, input: unknown): Promise<unknown> {
    const plugin = this.snapshot.plugins.find((item) => item.id === pluginId && item.enabled && item.status === "running");
    if (!plugin || !this.runtime) throw new Error("Plugin is not enabled or running.");
    return this.runtime.invokeAction(pluginId, actionId, input);
  }

  async setEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId) || !this.manifests.has(pluginId)) throw new Error("Plugin not found.");
    this.settings.enabled[pluginId] = enabled;
    await this.persistSettings();
    await this.syncRuntime(new Set([pluginId]));
    this.publish();
    return this.snapshot;
  }

  async createPlugin(input: { id: string; name: string; description: string }): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.id)) throw new Error("Plugin ID must use lowercase letters, numbers, and hyphens.");
    if (input.name.trim().length < 1 || input.name.trim().length > 80 || input.description.length > 400) throw new Error("Plugin name or description is outside the allowed length.");
    if (this.manifests.has(input.id) || this.errors.has(input.id)) throw new Error("Plugin ID is already installed.");
    const destination = path.join(this.directory, input.id);
    await mkdir(destination, { recursive: false });
    try {
      const packageJson = {
        name: `@microlink/${input.id}`,
        version: "0.1.0",
        type: "module",
        main: "index.mjs",
        microlink: { apiVersion: 1, id: input.id, name: input.name.trim(), description: input.description.trim(), icon: "puzzle", panels: [] }
      };
      await writeFile(path.join(destination, "package.json"), `${JSON.stringify(packageJson, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "index.mjs"), "export function activate() {\n  // Register plugin panels, tools, services, and events here.\n}\n", { encoding: "utf8", flag: "wx" });
      this.settings.enabled[input.id] = false;
      await this.persistSettings();
      this.dirtyPluginIds.add(input.id);
      await this.refresh();
      return this.snapshot;
    } catch (error) {
      await rm(destination, { recursive: true, force: true });
      throw error;
    }
  }

  async updatePlugin(input: { id: string; name?: string; description?: string }): Promise<PluginCatalogSnapshot> {
    const folder = this.pluginRoots.get(input.id);
    if (!folder || !this.manifests.has(input.id)) throw new Error("User plugin not found.");
    const canonicalRoot = await realpath(this.directory);
    const canonicalFolder = await realpath(folder);
    if (path.dirname(canonicalFolder) !== canonicalRoot) throw new Error("Plugin folder is outside the user plugin directory.");
    const packagePath = path.join(canonicalFolder, "package.json");
    const packageInfo = await lstat(packagePath);
    if (!packageInfo.isFile() || packageInfo.isSymbolicLink() || await realpath(path.dirname(packagePath)) !== canonicalFolder) throw new Error("Plugin package manifest must remain a regular file inside its package directory.");
    const packageValue: unknown = JSON.parse(await readFile(packagePath, "utf8"));
    if (!packageValue || typeof packageValue !== "object" || !("microlink" in packageValue) || !packageValue.microlink || typeof packageValue.microlink !== "object") throw new Error("Plugin package manifest is invalid.");
    const manifest = packageValue.microlink as Record<string, unknown>;
    if (input.name !== undefined) manifest.name = input.name.trim();
    if (input.description !== undefined) manifest.description = input.description.trim();
    const tempPath = `${packagePath}.${process.pid}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(packageValue, null, 2)}\n`, "utf8");
    await rename(tempPath, packagePath);
    this.dirtyPluginIds.add(input.id);
    await this.refresh();
    return this.snapshot;
  }

  async getPlugin(pluginId: string): Promise<PluginDescriptor> {
    const descriptor = this.snapshot.plugins.find((plugin) => plugin.id === pluginId);
    if (!descriptor) throw new Error("Plugin not found.");
    return descriptor;
  }

  async removePlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId)) throw new Error("Plugin not found.");
    const folder = this.pluginRoots.get(pluginId);
    if (!folder || !this.manifests.has(pluginId) && !this.errors.has(pluginId)) throw new Error("User plugin not found.");
    const info = await lstat(folder).catch(() => null);
    if (!info?.isDirectory() || info.isSymbolicLink()) throw new Error("Plugin folder is not a regular directory.");
    const [canonicalRoot, canonicalFolder] = await Promise.all([realpath(this.directory), realpath(folder)]);
    if (path.dirname(canonicalFolder) !== canonicalRoot) throw new Error("Plugin folder is outside the user plugin directory.");

    await this.runtime?.deactivate(pluginId);
    await rm(canonicalFolder, { recursive: true, force: false });
    delete this.settings.enabled[pluginId];
    await this.persistSettings();
    this.manifests.delete(pluginId);
    this.pluginRoots.delete(pluginId);
    this.errors.delete(pluginId);
    this.runtimeErrors.delete(pluginId);
    this.publish();
    return this.snapshot;
  }

  async installBundledPlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (pluginId !== "browser" && pluginId !== "terminal") throw new Error("Unknown bundled plugin.");
    if (this.manifests.has(pluginId) || this.errors.has(pluginId)) throw new Error("Plugin is already installed.");
    const source = path.join(this.builtInDirectory, pluginId);
    await readPluginManifest(source, pluginId, true);
    const destination = path.join(this.directory, pluginId);
    const destinationInfo = await lstat(destination).catch(() => null);
    if (destinationInfo) throw new Error("Plugin destination already exists.");
    await cp(source, destination, { recursive: true, errorOnExist: true, force: false, dereference: false });
    this.pluginRoots.set(pluginId, destination);
    this.manifests.set(pluginId, await readPluginManifest(destination, pluginId));
    delete this.settings.enabled[pluginId];
    await this.persistSettings();
    await this.syncRuntime(new Set([pluginId]));
    this.publish();
    return this.snapshot;
  }

  async dispose(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.watcher?.close();
    this.watcher = null;
    await this.runtime?.dispose();
    this.stopRuntimeSubscription?.();
    this.stopRuntimeSubscription = null;
    this.listeners.clear();
  }

  private scheduleRefresh(filePath: string): void {
    const relative = path.relative(this.directory, filePath);
    const pluginId = relative.split(path.sep)[0];
    if (pluginId && /^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId)) this.dirtyPluginIds.add(pluginId);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.refreshQueue = this.refreshQueue.then(() => this.refresh()).catch((error) => console.error("Plugin catalog refresh failed:", error));
    }, 100);
  }

  private async refresh(forceAll = false): Promise<void> {
    const changed = forceAll ? new Set(this.manifests.keys()) : new Set(this.dirtyPluginIds);
    this.dirtyPluginIds.clear();
    const folders = await listPluginDirectories(this.directory);
    const seen = new Set<string>();
    for (const folder of folders) {
      const pluginId = path.basename(folder);
      seen.add(pluginId);
      this.pluginRoots.set(pluginId, folder);
      try {
        this.manifests.set(pluginId, await readPluginManifest(folder, pluginId));
        this.errors.delete(pluginId);
      } catch (error) {
        this.errors.set(pluginId, error instanceof Error ? error.message : String(error));
      }
    }
    if (forceAll) for (const id of this.manifests.keys()) changed.add(id);
    for (const pluginId of this.manifests.keys()) if (!seen.has(pluginId)) this.manifests.delete(pluginId);
    for (const pluginId of this.pluginRoots.keys()) if (!seen.has(pluginId)) this.pluginRoots.delete(pluginId);
    for (const pluginId of this.errors.keys()) if (!seen.has(pluginId)) this.errors.delete(pluginId);
    for (const pluginId of changed) if (!seen.has(pluginId)) await this.runtime?.deactivate(pluginId);
    await this.syncRuntime(changed);
    this.publish();
  }

  private async installBundledDefaultsOnce(): Promise<void> {
    if (this.settings.bundledDefaultsInstalled) return;
    const folders = await listPluginDirectories(this.builtInDirectory, new Set());
    for (const folder of folders) {
      const pluginId = path.basename(folder);
      if (pluginId !== "browser" && pluginId !== "terminal") continue;
      await readPluginManifest(folder, pluginId, true);
      const destination = path.join(this.directory, pluginId);
      if (await lstat(destination).then(() => true).catch(() => false)) continue;
      await cp(folder, destination, { recursive: true, errorOnExist: true, force: false, dereference: false });
    }
    this.settings.bundledDefaultsInstalled = true;
    await this.persistSettings();
  }

  private async syncRuntime(changed: Set<string>): Promise<void> {
    if (!this.runtime) return;
    const available = new Map(this.manifests);
    const enabled = new Set([...available.keys()].filter((id) => this.settings.enabled[id] !== false && !this.errors.has(id)));
    const restart = new Set(changed);
    for (const id of changed) this.runtimeErrors.delete(id);
    let added: boolean;
    do {
      added = false;
      for (const [id, manifest] of available) if (manifest.dependencies?.some((dependency) => restart.has(dependency)) && !restart.has(id)) { restart.add(id); added = true; }
    } while (added);

    const order: string[] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycleNodes = new Set<string>();
    const visit = (id: string): void => {
      if (visited.has(id)) return;
      if (visiting.has(id)) { cycleNodes.add(id); return; }
      visiting.add(id);
      for (const dependency of available.get(id)?.dependencies ?? []) {
        if (!available.has(dependency)) { this.runtimeErrors.set(id, `Required plugin '${dependency}' is not installed.`); continue; }
        visit(dependency);
        if (cycleNodes.has(dependency)) cycleNodes.add(id);
      }
      visiting.delete(id); visited.add(id); order.push(id);
    };
    for (const id of available.keys()) visit(id);
    for (const id of cycleNodes) this.runtimeErrors.set(id, "Plugin dependency cycle detected.");

    for (const id of [...order].reverse()) if (!enabled.has(id) || restart.has(id) || this.errors.has(id) || this.runtimeErrors.has(id)) await this.runtime.deactivate(id);
    for (const id of order) {
      if (!enabled.has(id) || this.runtime.hasPlugin(id)) continue;
      const manifest = available.get(id)!;
      const failedDependency = (manifest.dependencies ?? []).find((dependency) => !enabled.has(dependency) || !this.runtime?.hasPlugin(dependency));
      if (failedDependency) { this.runtimeErrors.set(id, `Required plugin '${failedDependency}' is not running.`); continue; }
      if (cycleNodes.has(id)) continue;
      const root = this.pluginRoots.get(id);
      if (!root) continue;
      try { await this.runtime.activate(manifest, root); this.runtimeErrors.delete(id); }
      catch (error) { this.runtimeErrors.set(id, error instanceof Error ? error.message : String(error)); }
    }
  }

  private publish(): void {
    const plugins: PluginDescriptor[] = [];
    const ids = new Set([...this.manifests.keys(), ...this.errors.keys()]);
    for (const id of ids) {
      const error = this.errors.get(id);
      const manifest = this.manifests.get(id);
      const runtimeError = this.runtimeErrors.get(id);
      const runtimeStatus = this.runtime?.getStatus(id);
      const status = error ? "invalid" : runtimeError ? "error" : runtimeStatus ?? "stopped";
      if (manifest) plugins.push({ ...pluginDescriptor(manifest, this.settings.enabled[id] ?? true, status, runtimeError ?? error), mcpTools: this.runtime?.listTools().filter((tool) => tool.pluginId === id) ?? [] });
      else plugins.push({ apiVersion: 1, id, name: id, version: "?", description: "", icon: "puzzle", main: "", panels: [], enabled: false, status: "invalid", error });
    }
    plugins.sort((a, b) => a.name.localeCompare(b.name));
    this.snapshot = { revision: ++this.revision, plugins };
    for (const listener of this.listeners) {
      try { listener(this.snapshot); }
      catch (error) { console.error("Plugin catalog listener failed:", error); }
    }
  }

  private async persistSettings(): Promise<void> {
    await mkdir(this.userDataPath, { recursive: true });
    const tempFile = `${this.settingsFile}.${process.pid}.tmp`;
    await writeFile(tempFile, `${JSON.stringify(this.settings, null, 2)}\n`, "utf8");
    await rename(tempFile, this.settingsFile);
  }
}
