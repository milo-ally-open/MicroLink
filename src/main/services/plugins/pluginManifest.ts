import { lstat, readFile, realpath, readdir } from "node:fs/promises";
import path from "node:path";
import type { PluginDescriptor, PluginIcon, PluginManifest, PluginMcpGroup, PluginPanelDefinition, PluginRendererDefinition } from "../../../shared/contracts/plugins.ts";

export const MAX_PLUGIN_MANIFEST_BYTES = 64 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const BUILT_IN_PLUGIN_IDS = new Set(["browser", "terminal"]);
export const RESERVED_PLUGIN_IDS = BUILT_IN_PLUGIN_IDS;
export const BUILT_IN_PLUGIN_ICONS = new Set(["puzzle", "globe", "folder", "terminal", "sparkles", "file"]);

export interface StoredPluginSettings { enabled: Record<string, boolean> }
export interface VibeStudioPluginSkillRoot { path: string; id: string; name: string; version: string }

export function parsePluginManifest(value: unknown, packageFields?: { name?: unknown; version?: unknown; main?: unknown }, trustedBuiltIn = false): PluginManifest {
  if (!isRecord(value) || value.apiVersion !== 1 || typeof value.id !== "string" || !ID_PATTERN.test(value.id) ||
      (value.packageContractVersion !== undefined && value.packageContractVersion !== 1) ||
      !isBoundedText(packageFields?.name, 1, 214) ||
      !isBoundedText(value.name, 1, 80) || !isBoundedText(packageFields?.version, 1, 40) || !isBoundedText(value.description, 0, 400) ||
      !isIcon(value.icon) || (value.panels !== undefined && (!Array.isArray(value.panels) || value.panels.length > 12)) ||
      !isBoundedText(packageFields?.main, 1, 240) || !isRelativePath(packageFields!.main as string)) {
    throw new Error("Plugin package is invalid. Check package.json name, version, main and vibestudio metadata.");
  }
  const renderer = value.renderer === undefined ? undefined : parseRenderer(value.renderer);
  const panels = Array.isArray(value.panels) ? value.panels.map((panel) => parsePanel(panel, String(value.id), trustedBuiltIn, Boolean(renderer))) : [];
  if (new Set(panels.map((panel) => panel.id)).size !== panels.length) throw new Error("Plugin panel IDs must be unique within the plugin.");
  const mcpGroups = value.mcpGroups === undefined ? [] : parseMcpGroups(value.mcpGroups);
  const browserOrigins = value.browserOrigins === undefined ? undefined : parseBrowserOrigins(value.browserOrigins);
  if (value.skillsDirectory !== undefined && (typeof value.skillsDirectory !== "string" || !isRelativePath(value.skillsDirectory))) {
    throw new Error("skillsDirectory must be a relative path inside the plugin folder.");
  }
  return {
    apiVersion: 1,
    ...(value.packageContractVersion === 1 ? { packageContractVersion: 1 as const } : {}),
    id: value.id,
    name: value.name,
    version: packageFields!.version as string,
    description: value.description,
    icon: value.icon,
    main: (packageFields!.main as string).replaceAll("\\", "/"),
    ...(renderer ? { renderer } : {}),
    panels,
    ...(mcpGroups.length ? { mcpGroups } : {}),
    ...(browserOrigins ? { browserOrigins } : {}),
    ...(typeof value.skillsDirectory === "string" ? { skillsDirectory: value.skillsDirectory.replaceAll("\\", "/") } : {}),
    ...(value.dependencies === undefined ? {} : { dependencies: parseDependencies(value.dependencies) }),
    ...(trustedBuiltIn ? { builtIn: true } : {})
  };
}

function parseRenderer(value: unknown): PluginRendererDefinition {
  if (!isRecord(value) || typeof value.entry !== "string" || !isRelativePath(value.entry)) {
    throw new Error("vibestudio.renderer.entry must be a relative path inside the plugin package.");
  }
  return { entry: value.entry.replaceAll("\\", "/") };
}

function parseBrowserOrigins(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 16) throw new Error("vibestudio.browserOrigins must be an array of at most 16 HTTPS origins.");
  const origins = value.map((item) => {
    if (typeof item !== "string" || item.length > 256) throw new Error("vibestudio.browserOrigins must contain HTTPS origins.");
    let url: URL;
    try { url = new URL(item); } catch { throw new Error("vibestudio.browserOrigins must contain valid HTTPS origins."); }
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("vibestudio.browserOrigins entries must be HTTPS origins without credentials, paths, queries, or fragments.");
    }
    return url.origin;
  });
  return [...new Set(origins)];
}

function parseDependencies(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 32 || value.some((item) => typeof item !== "string" || !ID_PATTERN.test(item))) {
    throw new Error("vibestudio.dependencies must contain valid plugin IDs.");
  }
  return [...new Set(value as string[])];
}

function parseMcpGroups(value: unknown): PluginMcpGroup[] {
  if (!Array.isArray(value) || value.length > 12) throw new Error("mcpGroups must be an array with at most 12 groups.");
  const groups = value.map((group): PluginMcpGroup => {
    if (!isRecord(group) || typeof group.id !== "string" || !ID_PATTERN.test(group.id) || !isBoundedText(group.name, 1, 80) ||
        !isBoundedText(group.description, 0, 400) || !Array.isArray(group.toolIds) || group.toolIds.length > 64 ||
        group.toolIds.some((toolId) => typeof toolId !== "string" || !ID_PATTERN.test(toolId))) {
      throw new Error("Plugin MCP groups must list valid plugin tool IDs.");
    }
    return { id: group.id, name: group.name, description: group.description, toolIds: [...new Set(group.toolIds as PluginMcpGroup["toolIds"])] };
  });
  if (new Set(groups.map((group) => group.id)).size !== groups.length) throw new Error("Plugin MCP group IDs must be unique within the plugin.");
  const allToolIds = groups.flatMap((group) => group.toolIds);
  if (new Set(allToolIds).size !== allToolIds.length) throw new Error("Each plugin MCP tool ID must belong to exactly one MCP group.");
  return groups;
}

function parsePanel(value: unknown, pluginId: string, trustedBuiltIn: boolean, hasRenderer: boolean): PluginPanelDefinition {
  if (!isRecord(value) || typeof value.id !== "string" || !ID_PATTERN.test(value.id) || !isBoundedText(value.title, 1, 80) ||
      !isBoundedText(value.description, 0, 240) || !isIcon(value.icon)) {
    throw new Error("A plugin panel is invalid. Check its id, title, description, and icon.");
  }
  if (value.entry !== undefined && (typeof value.entry !== "string" || !isRelativePath(value.entry))) throw new Error("Panel entry must be a relative path inside the plugin package.");
  if (value.hostView !== undefined && ((value.hostView !== "browser" && value.hostView !== "terminal") || (!trustedBuiltIn && pluginId !== value.hostView))) throw new Error("A hostView can only be registered by its matching Browser or Terminal plugin package.");
  if (value.entry === undefined && value.hostView === undefined && !hasRenderer) throw new Error("A plugin panel must provide an entry file or the package must declare a renderer module.");
  return {
    id: value.id, title: value.title, description: value.description, icon: value.icon,
    ...(typeof value.entry === "string" ? { entry: value.entry.replaceAll("\\", "/") } : {}),
    ...(typeof value.hostView === "string" ? { hostView: value.hostView as "browser" | "terminal" } : {})
  };
}

export function resolvePluginRelativePath(pluginRoot: string, relativePath: string): string {
  if (!isRelativePath(relativePath)) throw new Error("Plugin paths must be relative to the plugin folder.");
  const resolved = path.resolve(pluginRoot, relativePath);
  const relative = path.relative(pluginRoot, resolved);
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Plugin path escapes its folder.");
  return resolved;
}

export async function readPluginManifest(pluginDirectory: string, expectedId: string, trustedBuiltIn = false): Promise<PluginManifest> {
  const rootInfo = await lstat(pluginDirectory);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error("Plugin folder must be a regular directory.");
  const root = await realpath(pluginDirectory);
  const manifestFile = path.join(pluginDirectory, "package.json");
  const fileInfo = await lstat(manifestFile);
  if (!fileInfo.isFile() || fileInfo.isSymbolicLink() || fileInfo.size > MAX_PLUGIN_MANIFEST_BYTES) throw new Error("package.json must be a regular file smaller than 64 KiB.");
  const resolvedFile = await realpath(manifestFile);
  if (path.dirname(resolvedFile) !== root) throw new Error("Plugin package manifest must stay inside its plugin folder.");
  const packageJson: unknown = JSON.parse(await readFile(resolvedFile, "utf8"));
  if (!isRecord(packageJson)) throw new Error("package.json must declare plugin metadata.");
  // Read packages authored before the Vibe Studio rebrand; new and updated
  // packages use the canonical `vibestudio` field.
  const metadata = isRecord(packageJson.vibestudio) ? packageJson.vibestudio : packageJson.microlink;
  if (!isRecord(metadata)) throw new Error("package.json must declare a vibestudio metadata object.");
  const packageMain = typeof packageJson.main === "string" ? packageJson.main : "";
  const manifest = parsePluginManifest(metadata, { name: packageJson.name, version: packageJson.version, main: packageMain }, trustedBuiltIn);
  if (manifest.id !== expectedId) throw new Error(`Plugin folder ID '${expectedId}' must match manifest ID '${manifest.id}'.`);
  const mainPath = resolvePluginRelativePath(root, manifest.main);
  const mainInfo = await lstat(mainPath).catch(() => null);
  if (!mainInfo?.isFile() || mainInfo.isSymbolicLink()) throw new Error("package.json main must point to a regular file inside the plugin package.");
  const resolvedMain = await realpath(mainPath);
  if (!resolvedMain.startsWith(`${root}${path.sep}`)) throw new Error("Plugin entry escapes its package folder.");
  for (const panel of manifest.panels) if (panel.entry) {
    const entry = resolvePluginRelativePath(root, panel.entry);
    const entryInfo = await lstat(entry).catch(() => null);
    if (!entryInfo?.isFile() || entryInfo.isSymbolicLink()) throw new Error(`Panel entry '${panel.entry}' must be a regular package file.`);
    const realEntry = await realpath(entry);
    if (!realEntry.startsWith(`${root}${path.sep}`)) throw new Error("Plugin panel entry escapes its package folder.");
  }
  if (manifest.renderer) {
    const entry = resolvePluginRelativePath(root, manifest.renderer.entry);
    const entryInfo = await lstat(entry).catch(() => null);
    if (!entryInfo?.isFile() || entryInfo.isSymbolicLink()) throw new Error(`Renderer entry '${manifest.renderer.entry}' must be a regular package file.`);
    const realEntry = await realpath(entry);
    if (!realEntry.startsWith(`${root}${path.sep}`)) throw new Error("Plugin renderer entry escapes its package folder.");
  }
  for (const icon of [manifest.icon, ...manifest.panels.map((panel) => panel.icon)]) if (isPluginIconAssetPath(icon)) {
    const iconPath = resolvePluginRelativePath(root, icon);
    const iconInfo = await lstat(iconPath).catch(() => null);
    if (!iconInfo?.isFile() || iconInfo.isSymbolicLink()) throw new Error(`Plugin icon '${icon}' must be a regular file inside the package.`);
    const realIcon = await realpath(iconPath);
    if (!realIcon.startsWith(`${root}${path.sep}`)) throw new Error("Plugin icon escapes its package folder.");
  }
  if (manifest.skillsDirectory) {
    const skillsRoot = resolvePluginRelativePath(root, manifest.skillsDirectory);
    const skillInfo = await lstat(skillsRoot).catch(() => null);
    if (!skillInfo?.isDirectory() || skillInfo.isSymbolicLink()) throw new Error("skillsDirectory must point to a regular directory inside the plugin folder.");
    const realSkillsRoot = await realpath(skillsRoot);
    if (realSkillsRoot !== root && !realSkillsRoot.startsWith(`${root}${path.sep}`)) throw new Error("skillsDirectory escapes its plugin folder.");
  }
  return manifest;
}

export function parseStoredPluginSettings(value: unknown): StoredPluginSettings {
  if (!isRecord(value) || !isRecord(value.enabled)) return { enabled: {} };
  const enabled = Object.fromEntries(Object.entries(value.enabled).filter((entry): entry is [string, boolean] => ID_PATTERN.test(entry[0]) && typeof entry[1] === "boolean"));
  return { enabled };
}

/** Shared user-level plugin Skills are visible to each supported Harness without merging their private Skill roots. */
export async function discoverVibeStudioPluginSkillRoots(userDataPath: string): Promise<VibeStudioPluginSkillRoot[]> {
  const roots = [path.join(userDataPath, "plugins"), bundledPluginRoot()];
  const settings = parseStoredPluginSettings(await readFile(path.join(userDataPath, "plugins.json"), "utf8").then((text) => JSON.parse(text)).catch(() => null));
  const result: VibeStudioPluginSkillRoot[] = [];
  for (const root of roots) for (const folder of await listPluginDirectories(root, root === roots[1] ? new Set<string>() : RESERVED_PLUGIN_IDS)) {
    const id = path.basename(folder);
    if (settings.enabled[id] === false) continue;
    try {
      const manifest = await readPluginManifest(folder, id, root === roots[1]);
      const skillsPath = resolvePluginRelativePath(folder, manifest.skillsDirectory ?? "skills");
      const info = await lstat(skillsPath).catch(() => null);
      if (!info?.isDirectory() || info.isSymbolicLink()) continue;
      const rootPath = await realpath(folder);
      const realSkillsPath = await realpath(skillsPath);
      if (realSkillsPath !== rootPath && !realSkillsPath.startsWith(`${rootPath}${path.sep}`)) continue;
      result.push({ path: realSkillsPath, id, name: manifest.name, version: manifest.version });
    } catch { /* Invalid plugin manifests are reported by PluginCatalogService. */ }
  }
  return result;
}

export function pluginDescriptor(manifest: PluginManifest, enabled: boolean, status: PluginDescriptor["status"] = "stopped", error?: string): PluginDescriptor {
  return { ...manifest, enabled, status, ...(error ? { error: error.slice(0, 500) } : {}) };
}

export async function listPluginDirectories(root: string, reserved = RESERVED_PLUGIN_IDS): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && ID_PATTERN.test(entry.name) && !reserved.has(entry.name)).map((entry) => path.join(root, entry.name));
}

export function bundledPluginRoot(): string {
  return typeof process.resourcesPath === "string"
    ? path.join(process.resourcesPath, "vibe-studio-plugins")
    : path.resolve(process.cwd(), "assets", "bundled-plugins");
}

function isRelativePath(value: string): boolean {
  return value.length > 0 && value.length <= 240 && !path.isAbsolute(value) && !/^[a-zA-Z]:/.test(value) && !value.split(/[\\/]+/).some((part) => part === ".." || part === "");
}
function isIcon(value: unknown): value is PluginIcon { return typeof value === "string" && value.length > 0 && value.length <= 240 && !/[\u0000-\u001f]/.test(value) && (BUILT_IN_PLUGIN_ICONS.has(value) || !isPluginIconAssetPath(value) || isRelativePath(value)); }
export function isPluginIconAssetPath(value: string): boolean { return /[\\/]/.test(value) || /\.(?:svg|png|jpe?g|webp)$/i.test(value); }
function isBoundedText(value: unknown, min: number, max: number): value is string { return typeof value === "string" && value.length >= min && value.length <= max && !value.includes("\0"); }
function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
