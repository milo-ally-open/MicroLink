import { readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

const MAX_SKILL_DEPTH = 6;
const MAX_PLUGIN_DEPTH = 5;

export interface CodexPluginSkillRoot {
  path: string;
  pluginId: string;
  pluginName: string;
  version: string;
}

function setPluginState(states: Map<string, boolean>, pluginId: string, enabled: unknown): void {
  if (typeof enabled === "boolean" && pluginId.length <= 240) states.set(pluginId.toLowerCase(), enabled);
}

function readPluginStatesFromJson(value: unknown, states: Map<string, boolean>): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const plugins = (value as Record<string, unknown>).plugins;
  if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) return;
  for (const [pluginId, settings] of Object.entries(plugins)) {
    if (settings && typeof settings === "object" && !Array.isArray(settings)) {
      setPluginState(states, pluginId, (settings as Record<string, unknown>).enabled);
    }
  }
}

function readPluginStatesFromToml(contents: string, states: Map<string, boolean>): void {
  let currentPlugin = "";
  for (const line of contents.split(/\r?\n/)) {
    const section = /^\s*\[plugins\.(?:"((?:[^"\\]|\\.)*)"|'([^']+)'|([A-Za-z0-9_@.-]+))\]\s*(?:#.*)?$/.exec(line);
    if (section) {
      currentPlugin = (section[1] ?? section[2] ?? section[3] ?? "").replace(/\\(["\\])/g, "$1");
      continue;
    }
    if (/^\s*\[/.test(line)) { currentPlugin = ""; continue; }
    if (!currentPlugin) continue;
    const enabled = /^\s*enabled\s*=\s*(true|false)\s*(?:#.*)?$/i.exec(line)?.[1];
    if (enabled !== undefined) setPluginState(states, currentPlugin, enabled.toLowerCase() === "true");
  }
}

async function codexPluginStates(homePath: string, codeConfig?: string): Promise<Map<string, boolean>> {
  const states = new Map<string, boolean>();
  try { readPluginStatesFromToml(await readFile(path.join(homePath, "config.toml"), "utf8"), states); }
  catch { /* A home without config has no explicitly enabled plugins. */ }
  if (codeConfig) {
    try { readPluginStatesFromJson(JSON.parse(codeConfig), states); }
    catch { /* Codex itself reports malformed CODEX_CONFIG; discovery stays best-effort. */ }
  }
  return states;
}

function pathIsWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function compareVersions(left: { directory: string; version: string; modified: number }, right: { directory: string; version: string; modified: number }): number {
  const a = left.version.match(/\d+|\D+/g) ?? [left.version];
  const b = right.version.match(/\d+|\D+/g) ?? [right.version];
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const x = a[index] ?? "";
    const y = b[index] ?? "";
    if (x === y) continue;
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) return Number(x) - Number(y);
    const order = x.localeCompare(y);
    if (order) return order;
  }
  return left.modified - right.modified || left.directory.localeCompare(right.directory);
}

/**
 * Skill roots from enabled Codex plugins only. Cache presence alone is not
 * treated as installation: an explicit plugin setting or an install record
 * covered by an enabled `_default` setting is required.
 */
export async function readEnabledCodexPluginSkillRoots(input: {
  homePath: string;
  codeConfig?: string;
  pluginsAllowed?: boolean;
}): Promise<CodexPluginSkillRoot[]> {
  if (input.pluginsAllowed === false) return [];
  const states = await codexPluginStates(input.homePath, input.codeConfig);
  const defaultEnabled = states.get("_default") === true;
  const cacheRoot = path.join(input.homePath, "plugins", "cache");
  let marketplaces;
  try { marketplaces = await readdir(cacheRoot, { withFileTypes: true }); } catch { return []; }
  const selected: CodexPluginSkillRoot[] = [];
  for (const marketplace of marketplaces.filter((entry) => entry.isDirectory())) {
    const marketplacePath = path.join(cacheRoot, marketplace.name);
    let plugins;
    try { plugins = await readdir(marketplacePath, { withFileTypes: true }); } catch { continue; }
    for (const plugin of plugins.filter((entry) => entry.isDirectory())) {
      const pluginId = `${plugin.name}@${marketplace.name}`;
      const explicitlyEnabled = states.get(pluginId.toLowerCase());
      if (explicitlyEnabled === false) continue;
      const installMarker = path.join(marketplacePath, plugin.name, ".codex-remote-plugin-install.json");
      let hasInstallMarker = false;
      try { hasInstallMarker = (await stat(installMarker)).isFile(); } catch { /* Bundled plugins may use config.toml as their install record. */ }
      if (explicitlyEnabled !== true && !(defaultEnabled && hasInstallMarker)) continue;

      let versions;
      try { versions = await readdir(path.join(marketplacePath, plugin.name), { withFileTypes: true }); } catch { continue; }
      const candidates: Array<{ directory: string; version: string; modified: number; manifest: Record<string, unknown>; pluginRoot: string }> = [];
      for (const versionEntry of versions.filter((entry) => entry.isDirectory())) {
        const pluginRoot = path.join(marketplacePath, plugin.name, versionEntry.name);
        const manifestPath = path.join(pluginRoot, ".codex-plugin", "plugin.json");
        try {
          const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
          const rootReal = await realpath(pluginRoot);
          if (!pathIsWithin(await realpath(cacheRoot), rootReal)) continue;
          const info = await stat(manifestPath);
          candidates.push({ directory: versionEntry.name, version: typeof manifest.version === "string" ? manifest.version : versionEntry.name, modified: info.mtimeMs, manifest, pluginRoot: rootReal });
        } catch { /* Incomplete or invalid cache entries are ignored. */ }
      }
      const latest = candidates.sort(compareVersions).at(-1);
      if (!latest) continue;
      const declared = latest.manifest.skills;
      const skillDirectories = typeof declared === "string" ? [declared] : Array.isArray(declared) ? declared.filter((entry): entry is string => typeof entry === "string") : [];
      const manifestName = typeof latest.manifest.name === "string" ? latest.manifest.name : plugin.name;
      const ui = latest.manifest.interface && typeof latest.manifest.interface === "object" ? latest.manifest.interface as Record<string, unknown> : {};
      const pluginName = typeof ui.displayName === "string" && ui.displayName.trim() ? ui.displayName.trim() : manifestName;
      for (const relative of skillDirectories) {
        if (!relative.trim() || path.isAbsolute(relative)) continue;
        const candidatePath = path.resolve(latest.pluginRoot, relative);
        if (!pathIsWithin(latest.pluginRoot, candidatePath)) continue;
        try {
          const resolved = await realpath(candidatePath);
          if (!pathIsWithin(latest.pluginRoot, resolved) || !(await stat(resolved)).isDirectory()) continue;
          selected.push({ path: resolved, pluginId, pluginName, version: latest.version });
        } catch { /* Missing manifest-declared skill directories are unavailable. */ }
      }
    }
  }
  return selected;
}

/**
 * Names of installed Codex skills. A skill is a directory holding `SKILL.md`;
 * its front matter may override the directory name. Unreadable trees simply
 * contribute nothing, because the inventory is informational.
 */
export async function readCodexSkills(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_SKILL_DEPTH) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name.toLowerCase() === "skill.md")) {
      const directoryName = path.basename(directory);
      let name = directoryName;
      try {
        const contents = await readFile(path.join(directory, "SKILL.md"), "utf8");
        name = /^---\s*\r?\n[\s\S]*?^name:\s*["']?([^\r\n"']+)["']?\s*$/m.exec(contents)?.[1]?.trim() || directoryName;
      } catch { /* The directory name remains a useful inventory label. */ }
      found.add(name);
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

/** Directory names of installed Codex plugins, marked by their install record. */
export async function readCodexPlugins(root: string): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_PLUGIN_DEPTH) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    if (entries.some((entry) => entry.isFile() && entry.name === ".codex-remote-plugin-install.json")) {
      found.add(path.basename(directory));
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root, 0);
  return [...found].sort((left, right) => left.localeCompare(right));
}

/** MCP servers declared by CODEX_CONFIG or by the isolated CODEX_HOME config. */
export async function readCodexMcpServers(homePath: string): Promise<string[]> {
  const names = new Set<string>();
  const configured = process.env.CODEX_CONFIG;
  if (configured) {
    try {
      const parsed = JSON.parse(configured) as { mcp_servers?: unknown };
      const servers = parsed.mcp_servers;
      if (servers && typeof servers === "object" && !Array.isArray(servers)) {
        for (const id of Object.keys(servers)) names.add(id);
      }
    } catch { /* Invalid optional overrides are handled by Codex itself. */ }
  }
  try {
    const contents = await readFile(path.join(homePath, "config.toml"), "utf8");
    let inServerTable = false;
    for (const line of contents.split(/\r?\n/)) {
      const header = /^\s*\[\[?mcp_servers(?:\.(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)))?\]\]?\s*(?:#.*)?$/.exec(line);
      if (header) {
        inServerTable = true;
        const id = header[1] ?? header[2] ?? header[3];
        if (id) names.add(id);
        continue;
      }
      if (/^\s*\[/.test(line)) { inServerTable = false; continue; }
      if (inServerTable) {
        const declaredName = /^\s*name\s*=\s*["']([^"']+)["']/.exec(line)?.[1];
        if (declaredName) names.add(declaredName);
      }
    }
  } catch { /* A missing Codex config is a valid empty inventory. */ }
  return [...names].sort((left, right) => left.localeCompare(right));
}
