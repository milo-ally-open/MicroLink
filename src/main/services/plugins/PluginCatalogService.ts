import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { watch, type FSWatcher } from "chokidar";
import type { PluginCatalogSnapshot, PluginDescriptor, PluginManifest } from "../../../shared/contracts/plugins.ts";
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
    await this.syncRuntime(new Set([pluginId]));
    this.publish();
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
      const htmlText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
      const packageJson = {
        name: `@microlink/${input.id}`,
        version: "0.1.0",
        type: "module",
        main: "index.mjs",
        microlink: {
          apiVersion: 1,
          packageContractVersion: 1,
          id: input.id,
          name: pluginName,
          description: pluginDescription,
          icon: "puzzle",
          panels: [{ id: "main", title: pluginName, description: pluginDescription, icon: "puzzle", entry: "renderer/index.html" }],
          skillsDirectory: "skills",
          mcpGroups: [{ id: "core", name: `${pluginName} Core`, description: `Agent operations provided by ${pluginName}.`, toolIds: ["get-status"] }],
          dependencies: []
        }
      };
      await writeFile(path.join(destination, "package.json"), `${JSON.stringify(packageJson, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      await mkdir(path.join(destination, "renderer"));
      await mkdir(path.join(destination, "skills", input.id), { recursive: true });
      await writeFile(path.join(destination, "index.mjs"), `export function activate(api) {
  api.registerAction("get-status", async () => ({ pluginId: api.pluginId, status: "ready" }));

  api.registerTool({
    id: "get-status",
    name: "Get plugin status",
    description: ${JSON.stringify(`Check that the ${pluginName} plugin backend is running.`)},
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  }, async () => ({ pluginId: api.pluginId, status: "ready" }));
}
`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "renderer", "index.html"), `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <title>${htmlText(pluginName)}</title>
    <link rel="stylesheet" href="./style.css" />
  </head>
  <body>
    <main>
      <p class="eyebrow">MICROLINK PLUGIN</p>
      <h1>${htmlText(pluginName)}</h1>
      <p class="description">${htmlText(pluginDescription)}</p>
      <section class="status-card" aria-live="polite">
        <span class="status-dot"></span>
        <span id="status">Checking plugin backend…</span>
      </section>
    </main>
    <script type="module" src="./index.js"></script>
  </body>
</html>
`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "renderer", "index.js"), `const status = document.querySelector("#status");
const requestId = crypto.randomUUID();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (message?.channel !== "microlink-plugin" || message.id !== requestId) return;
  status.textContent = message.ok ? "Backend connected · " + message.result.status : "Backend unavailable · " + message.error;
});

window.parent.postMessage({
  channel: "microlink-plugin",
  type: "invoke-action",
  id: requestId,
  actionId: "get-status",
  input: {}
}, "*");
`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "renderer", "style.css"), `:root {
  color-scheme: light dark;
  font: 13px/1.5 "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif;
  color: var(--ml-ink);
  background: var(--ml-canvas);
  --ml-canvas: light-dark(#f7f7f5, #0b0b0a);
  --ml-surface: light-dark(#ffffff, #171716);
  --ml-ink: light-dark(#171716, #f1f1ef);
  --ml-muted: light-dark(#777773, #a4a4a0);
  --ml-line: light-dark(#e6e6e2, #343432);
  --ml-radius-card: 12px;
  --ml-radius-control: 8px;
  --ml-space-2: 8px;
  --ml-space-3: 12px;
  --ml-space-4: 16px;
  --ml-space-5: 24px;
}
* { box-sizing: border-box; }
body { min-width: 0; min-height: 100vh; margin: 0; padding: clamp(16px, 3vw, 28px); color: var(--ml-ink); background: var(--ml-canvas); }
main { width: min(100%, 760px); margin: 0 auto; }
.eyebrow { margin: 0 0 var(--ml-space-2); color: var(--ml-muted); font-size: 11px; letter-spacing: .08em; }
h1 { margin: 0; font-size: 22px; line-height: 1.25; font-weight: 600; }
.description { margin: var(--ml-space-2) 0 0; color: var(--ml-muted); }
.status-card { display: flex; align-items: center; gap: var(--ml-space-3); margin-top: var(--ml-space-5); padding: var(--ml-space-4); border: 1px solid var(--ml-line); border-radius: var(--ml-radius-card); background: var(--ml-surface); }
.status-dot { width: 9px; height: 9px; flex: none; border-radius: 50%; background: var(--ml-muted); }
button, input, select, textarea { color: inherit; font: inherit; }
button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--ml-muted); outline-offset: 2px; }
@media (max-width: 520px) { body { padding: 16px; } }
`, { encoding: "utf8", flag: "wx" });
      const skillName = pluginName.replaceAll(":", "-");
      await writeFile(path.join(destination, "skills", input.id, "SKILL.md"), `---
name: ${skillName}
description: Use the ${skillName} plugin's MCP tools to operate its renderer-backed feature.
microlink-mcp-group: ${input.id}/core
---

# ${skillName}

Use this Skill when a task requires the ${pluginName} plugin. First inspect the available tools in the ${input.id}/core group and read each tool description and input schema. Use only those tools for this plugin's backend operations. The plugin renderer is a human-facing view of the same feature; do not assume that displaying data in the panel performs an Agent operation.

## Workflow

1. Check the current plugin state and relevant data with the plugin's read/status tools.
2. Validate required identifiers and values before changing state.
3. Call the narrowest matching MCP tool and inspect its complete result.
4. Report what changed, including any operation that failed. Do not claim success without a successful tool result.

## Tool group

The ${input.id}/core group is declared in package.json under microlink.mcpGroups. Its initial tool is get-status. Keep this Skill aligned with that group's registered tool IDs and schemas when the package changes.
`, { encoding: "utf8", flag: "wx" });
      await writeFile(path.join(destination, "README.md"), `# ${pluginName}

${pluginDescription}

This MicroLink plugin is a complete Node.js package with a backend entry point (index.mjs), a sandboxed Renderer panel (renderer/), and an Agent Skill linked to its MCP tool group (skills/${input.id}/SKILL.md).

The starter status action and MCP tool demonstrate the Renderer-to-backend boundary. Add feature logic to the backend and call it from the panel only through registered actions. Add Agent operations as MCP tools, then update the matching MCP group and Skill together. Never use Node, Electron, or direct IPC from the Renderer.
`, { encoding: "utf8", flag: "wx" });
      this.settings.enabled[input.id] = true;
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
    await this.syncRuntime(changed);
    this.publish();
  }

  private async syncRuntime(changed: Set<string>): Promise<void> {
    if (!this.runtime) return;
    const available = new Map(this.manifests);
    const enabled = new Set([...available.keys()].filter((id) => (available.get(id)?.builtIn || this.settings.enabled[id] !== false) && !this.errors.has(id)));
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
      if (manifest) plugins.push({ ...pluginDescriptor(manifest, manifest.builtIn ? true : this.settings.enabled[id] ?? true, status, runtimeError ?? error), mcpTools: this.runtime?.listTools().filter((tool) => tool.pluginId === id) ?? [] });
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
