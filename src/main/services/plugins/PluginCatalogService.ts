import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { watch, type FSWatcher } from "chokidar";
import type { PluginCatalogSnapshot, PluginDescriptor, PluginManifest, PluginRuntimeLog } from "../../../shared/contracts/plugins.ts";
import { BUILT_IN_PLUGIN_IDS, bundledPluginRoot, listPluginDirectories, parseStoredPluginSettings, pluginDescriptor, readPluginManifest, resolvePluginRelativePath } from "./pluginManifest.ts";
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
  private rendererRevisions = new Map<string, number>();
  private readonly logs = new Map<string, PluginRuntimeLog[]>();
  private stopRuntimeSubscription: (() => void) | null = null;
  private disposed = false;

  constructor(userDataPath: string, builtInDirectory = bundledPluginRoot(), runtime?: PluginRuntimeService) {
    this.userDataPath = userDataPath;
    this.builtInDirectory = builtInDirectory;
    this.runtime = runtime;
    this.directory = path.join(userDataPath, "plugins");
    this.settingsFile = path.join(userDataPath, "plugins.json");
  }

  async initialize(): Promise<void> {
    this.disposed = false;
    await mkdir(this.directory, { recursive: true });
    const pluginRootInfo = await lstat(this.directory);
    if (!pluginRootInfo.isDirectory() || pluginRootInfo.isSymbolicLink()) throw new Error("The VibeStudio plugin development directory must be a regular directory.");
    this.settings = parseStoredPluginSettings(await readFile(this.settingsFile, "utf8").then((text) => JSON.parse(text)).catch(() => null));
    this.stopRuntimeSubscription = this.runtime?.subscribe((event) => {
      if (event.type === "log") {
        const entries = this.logs.get(event.pluginId) ?? [];
        entries.push({ level: event.level, message: event.message, createdAt: event.createdAt });
        if (entries.length > 100) entries.splice(0, entries.length - 100);
        this.logs.set(event.pluginId, entries);
      }
      this.publish();
    }) ?? null;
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
    if (this.manifests.get(pluginId)?.builtIn) throw new Error("Built-in plugins cannot be disabled.");
    this.settings.enabled[pluginId] = enabled;
    await this.persistSettings();
    this.dirtyPluginIds.add(pluginId);
    await this.enqueueRefresh();
    return this.snapshot;
  }

  /** Restart one plugin package and synchronously republish its UI, Skill, and MCP registrations. */
  async refreshPlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId) || !this.manifests.has(pluginId)) throw new Error("Plugin not found.");
    this.dirtyPluginIds.add(pluginId);
    await this.enqueueRefresh();
    return this.snapshot;
  }

  async createPlugin(input: { id: string; name: string; description: string }): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.id)) throw new Error("Plugin ID must use lowercase letters, numbers, and hyphens.");
    if (input.name.trim().length < 1 || input.name.trim().length > 80 || /[\r\n\u0000-\u001f]/.test(input.name) || input.description.length > 400) throw new Error("Plugin name or description is outside the allowed length.");
    if (this.manifests.has(input.id) || this.errors.has(input.id)) throw new Error("Plugin ID is already installed.");
    const destination = path.join(this.directory, input.id);
    await mkdir(destination, { recursive: false });
    try {
      const pluginName = input.name.trim();
      const pluginDescription = input.description.trim();
      const packageJson = {
        name: `@vibestudio/${input.id}`,
        version: "0.1.0",
        type: "module",
        main: "index.mjs",
        vibestudio: {
          apiVersion: 1,
          id: input.id,
          name: pluginName,
          description: pluginDescription,
          icon: "puzzle",
          dependencies: []
        }
      };
      await writeFile(path.join(destination, "package.json"), `${JSON.stringify(packageJson, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "index.mjs"), `/**
 * VibeStudio lifecycle adapter. Build any Node.js application structure you need
 * beside this entry point; register MCP tools, Skills, or panels only when your
 * package needs those integrations.
 */
export async function activate(api) {
  api.log("info", "${pluginName.replaceAll("\"", "\\\"")} started");
  return async () => {};
}

`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "README.md"), `# ${pluginName}\n\n${pluginDescription}\n\nThis is a standard Node.js package hosted by VibeStudio. Organize its source, dependencies, services, and optional UI however the application needs. Add VibeStudio panels, MCP tools, or Skills only when the package needs to integrate those capabilities.\n`, { encoding: "utf8", flag: "wx" });
      this.settings.enabled[input.id] = true;
      await this.persistSettings();
      this.dirtyPluginIds.add(input.id);
      await this.enqueueRefresh();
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
    if (!packageValue || typeof packageValue !== "object" || Array.isArray(packageValue)) throw new Error("Plugin package manifest is invalid.");
    const packageRecord = packageValue as Record<string, unknown>;
    const manifest = ("vibestudio" in packageRecord ? packageRecord.vibestudio : "microlink" in packageRecord ? packageRecord.microlink : undefined) as Record<string, unknown> | undefined;
    if (!manifest) throw new Error("Plugin package manifest is invalid.");
    if (input.name !== undefined) manifest.name = input.name.trim();
    if (input.description !== undefined) manifest.description = input.description.trim();
    const tempPath = `${packagePath}.${process.pid}.tmp`;
    if ("microlink" in packageRecord) delete packageRecord.microlink;
    packageRecord.vibestudio = manifest;
    await writeFile(tempPath, `${JSON.stringify(packageRecord, null, 2)}\n`, "utf8");
    await rename(tempPath, packagePath);
    this.dirtyPluginIds.add(input.id);
    await this.enqueueRefresh();
    return this.snapshot;
  }

  async getPlugin(pluginId: string): Promise<PluginDescriptor> {
    const descriptor = this.snapshot.plugins.find((plugin) => plugin.id === pluginId);
    if (!descriptor) throw new Error("Plugin not found.");
    return descriptor;
  }

  async removePlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId)) throw new Error("Plugin not found.");
    if (this.manifests.get(pluginId)?.builtIn) throw new Error("Built-in plugins cannot be removed.");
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
    this.logs.delete(pluginId);
    this.publish();
    return this.snapshot;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.watcher?.close();
    this.watcher = null;
    await this.refreshQueue.catch(() => undefined);
    await this.runtime?.dispose();
    this.stopRuntimeSubscription?.();
    this.stopRuntimeSubscription = null;
    this.listeners.clear();
  }

  private scheduleRefresh(filePath: string): void {
    if (this.disposed) return;
    const relative = path.relative(this.directory, filePath);
    const pluginId = relative.split(path.sep)[0];
    if (pluginId && /^[a-z0-9][a-z0-9-]{0,63}$/.test(pluginId)) this.dirtyPluginIds.add(pluginId);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.disposed) return;
      this.timer = null;
      void this.enqueueRefresh().catch((error) => console.error("Plugin catalog refresh failed:", error));
    }, 100);
  }

  private async refresh(forceAll = false): Promise<void> {
    if (this.disposed) return;
    const changed = forceAll ? new Set(this.manifests.keys()) : new Set(this.dirtyPluginIds);
    const previousManifests = new Map([...changed].map((id) => [id, this.manifests.get(id)] as const));
    this.dirtyPluginIds.clear();
    const folders = await listPluginDirectories(this.directory);
    const seen = new Set<string>();
    for (const folder of await listPluginDirectories(this.builtInDirectory, new Set())) {
      const pluginId = path.basename(folder);
      if (!BUILT_IN_PLUGIN_IDS.has(pluginId)) continue;
      seen.add(pluginId);
      this.pluginRoots.set(pluginId, folder);
      try {
        this.manifests.set(pluginId, await readPluginManifest(folder, pluginId, true));
        this.errors.delete(pluginId);
      } catch (error) {
        this.errors.set(pluginId, error instanceof Error ? error.message : String(error));
      }
    }
    for (const folder of folders) {
      const pluginId = path.basename(folder);
      if (BUILT_IN_PLUGIN_IDS.has(pluginId)) continue;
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
    for (const pluginId of changed) if (seen.has(pluginId)) this.rendererRevisions.set(pluginId, (this.rendererRevisions.get(pluginId) ?? 0) + 1);
    await this.syncRuntime(changed);
    for (const id of changed) {
      const previous = previousManifests.get(id);
      if (previous && this.runtime?.hasPlugin(id) && (this.errors.has(id) || this.runtimeErrors.has(id))) this.manifests.set(id, previous);
    }
    this.publish();
  }

  private enqueueRefresh(forceAll = false): Promise<void> {
    const task = this.refreshQueue.then(() => this.refresh(forceAll));
    this.refreshQueue = task.catch((error) => { console.error("Plugin catalog refresh failed:", error); });
    return task;
  }

  private async syncRuntime(changed: Set<string>): Promise<void> {
    if (!this.runtime) return;
    const available = new Map(this.manifests);
    const enabled = new Set([...available.keys()].filter((id) => (available.get(id)?.builtIn || this.settings.enabled[id] !== false) && (!this.errors.has(id) || this.runtime?.hasPlugin(id))));
    const restart = new Set([...changed].filter((id) => !this.errors.has(id)));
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

    // Changed packages are replaced transactionally by PluginRuntimeService.
    // Do not tear down the working process before the candidate is known good.
    for (const id of [...order].reverse()) if (!enabled.has(id) || this.errors.has(id) && !this.runtime.hasPlugin(id) || this.runtimeErrors.has(id) && !this.runtime.hasPlugin(id)) await this.runtime.deactivate(id);
    for (const id of order) {
      if (!enabled.has(id) || this.runtime.hasPlugin(id) && !restart.has(id)) continue;
      const manifest = available.get(id)!;
      const failedDependency = (manifest.dependencies ?? []).find((dependency) => !enabled.has(dependency) || !this.runtime?.hasPlugin(dependency));
      if (failedDependency) { this.runtimeErrors.set(id, `Required plugin '${failedDependency}' is not running.`); continue; }
      if (cycleNodes.has(id)) continue;
      const root = this.pluginRoots.get(id);
      if (!root) continue;
      try { await installPluginDependencies(root); await this.runtime.activate(manifest, root); this.runtimeErrors.delete(id); }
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
      const status = runtimeStatus === "running" ? "running" : error ? "invalid" : runtimeError ? "error" : runtimeStatus ?? "stopped";
      if (manifest) plugins.push({ ...pluginDescriptor(manifest, manifest.builtIn ? true : this.settings.enabled[id] ?? true, status, runtimeError ?? error), rendererRevision: this.rendererRevisions.get(id) ?? 0, mcpTools: this.runtime?.listTools().filter((tool) => tool.pluginId === id) ?? [], logs: [...(this.logs.get(id) ?? [])] });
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

/** Install package dependencies before activation, and again only when dependency metadata changes. */
async function installPluginDependencies(directory: string): Promise<void> {
  const packageValue = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8")) as Record<string, unknown>;
  const dependencyFields = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  const dependencies = Object.fromEntries(dependencyFields.map((key) => [key, packageValue[key] ?? {}]));
  if (!dependencyFields.some((key) => {
    const value = packageValue[key];
    return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;
  })) return;

  const lockFiles = ["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"];
  const readLocks = () => Promise.all(lockFiles.map(async (name) => [name, await readFile(path.join(directory, name), "utf8").catch(() => "")] as const));
  const locks = await readLocks();
  const fingerprint = createHash("sha256").update(JSON.stringify({ dependencies, locks })).digest("hex");
  const markerPath = path.join(directory, ".vibestudio-dependencies.json");
  const installedFingerprint = await readFile(markerPath, "utf8").then((text) => (JSON.parse(text) as { fingerprint?: unknown }).fingerprint).catch(() => null);
  if (installedFingerprint === fingerprint) return;

  const packageManager = locks.find(([name, content]) => content && name === "pnpm-lock.yaml") ? "pnpm"
    : locks.find(([name, content]) => content && name === "yarn.lock") ? "yarn" : "npm";
  const args = packageManager === "pnpm" ? ["install"] : packageManager === "yarn" ? ["install", "--non-interactive"] : ["install", "--no-audit", "--no-fund"];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(packageManager, args, { cwd: directory, windowsHide: true, shell: process.platform === "win32", stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const append = (chunk: Buffer) => { output = `${output}${chunk.toString("utf8")}`.slice(-8000); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Installing ${packageManager} dependencies timed out after 5 minutes.`)); }, 5 * 60_000);
    timer.unref();
    child.once("error", (error) => { clearTimeout(timer); reject(new Error(`Could not start ${packageManager} for plugin dependencies: ${error.message}`)); });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${packageManager} install failed with exit code ${code ?? "unknown"}.${output ? `\n${output}` : ""}`));
      else resolve();
    });
  });
  const installed = createHash("sha256").update(JSON.stringify({ dependencies, locks: await readLocks() })).digest("hex");
  await writeFile(markerPath, `${JSON.stringify({ fingerprint: installed })}\n`, "utf8");
}
