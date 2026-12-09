import { createHash } from "node:crypto";
import { readFile, readdir, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { AgentConfiguration, AgentId } from "../../../../shared/contracts/agent";
import type { HarnessConfiguration } from "../../../../shared/contracts/harness";
import type { AppLanguage } from "../../../../shared/contracts/application";
import type { AgentSkillDescriptor, AgentSkillSelection } from "../../../../shared/contracts/skills";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities.ts";
import { resolveCodexHome, resolveDshAccountHome } from "./harnessAccountHome.ts";
import { resolveHarnessDshHome } from "../dsh/dshHome.ts";
import { readDeepSeekFilesystemSkillConfig } from "../dsh/dshInventory.ts";
import { readEnabledCodexPluginSkillRoots } from "../codex/codexInventory.ts";
import { discoverMicroLinkPluginSkillRoots } from "../../plugins/pluginManifest.ts";

interface FoundSkill extends AgentSkillDescriptor { directory: string; content: string }
interface SkillRoot {
  path: string;
  source: AgentSkillDescriptor["source"];
  identity: string;
  sourceName?: string;
  sourceVersion?: string;
}
const MAX_DEPTH = 6;
const MAX_SKILL_BYTES = 256 * 1024;
const MAX_REFERENCE_BYTES = 96 * 1024;
const FILE_REFERENCE = /\]\(([^)#]+)\)/gi;
const TEXT_EXTENSIONS = new Set([".md", ".txt", ".json", ".yaml", ".yml", ".toml", ".csv", ".xml"]);

function frontMatter(content: string, key: string): string {
  const block = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(content)?.[1] ?? "";
  return new RegExp(`^${key}:\\s*["']?([^\\r\\n"']+)["']?\\s*$`, "m").exec(block)?.[1]?.trim() ?? "";
}

function stableId(harnessId: string, root: SkillRoot, directory: string): string {
  return createHash("sha256").update(`${harnessId}\0${root.source}\0${root.identity}\0${path.relative(root.path, directory).replaceAll(path.sep, "/")}`).digest("hex");
}

async function readSkillFile(file: string): Promise<string | null> {
  try {
    const data = await readFile(file);
    return data.byteLength <= MAX_SKILL_BYTES ? data.toString("utf8") : null;
  } catch { return null; }
}

async function scanRoot(agent: AgentConfiguration, root: SkillRoot): Promise<FoundSkill[]> {
  const found: FoundSkill[] = [];
  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    const skillEntry = entries.find((entry) => entry.isFile() && entry.name.toLowerCase() === "skill.md");
    if (skillEntry) {
      const file = path.join(directory, skillEntry.name);
      const content = await readSkillFile(file);
      if (!content) return;
      const name = frontMatter(content, "name") || path.basename(directory);
      const description = frontMatter(content, "description");
      const contentHash = createHash("sha256").update(content).digest("hex");
      found.push({
        id: stableId(agent.harnessId, root, directory), agentId: agent.id, harnessId: agent.harnessId,
        name, description, contentHash, source: root.source, sourceName: root.sourceName,
        sourceId: root.source === "plugin" || root.source === "provider" || root.source === "microlink-plugin" ? root.identity : undefined,
        sourceVersion: root.sourceVersion, directory, content
      });
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root.path, 0);
  return found;
}

function envValue(harness: HarnessConfiguration | undefined, name: string): string {
  const entry = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === name);
  return typeof entry?.[1] === "string" ? entry[1].trim() : "";
}

async function rootsFor(agent: AgentConfiguration, harness: HarnessConfiguration | undefined, userDataPath: string, workspaceFolders: string[]): Promise<SkillRoot[]> {
  const profile = capabilityProfileOf(agent.harnessProfile);
  if (profile !== "codex" && profile !== "deepseek") return [];
  const home = profile === "codex"
    ? resolveCodexHome(harness, userDataPath).path
    : (harness ? resolveDshAccountHome(harness, userDataPath).path : resolveHarnessDshHome(undefined, userDataPath));
  const bundledMicroLinkSkills = typeof process.resourcesPath === "string"
    ? path.join(process.resourcesPath, "microlink-skills")
    : path.resolve(process.cwd(), "assets", "bundled-skills");
  const roots: SkillRoot[] = [
    { path: bundledMicroLinkSkills, source: "provider", identity: "microlink-bundled", sourceName: "MicroLink" },
    { path: path.join(home, "skills"), source: "user", identity: `user:${path.resolve(home)}` }
  ];
  const microLinkPluginRoots = await discoverMicroLinkPluginSkillRoots(userDataPath);
  roots.push(...microLinkPluginRoots.map((plugin) => ({
    path: plugin.path, source: "microlink-plugin" as const, identity: `microlink-plugin:${plugin.id}@${plugin.version}`,
    sourceName: plugin.name, sourceVersion: plugin.version
  })));
  if (profile === "codex") {
    const pluginCapability = !agent.capabilities || agent.capabilities.mode !== "custom" || agent.capabilities.plugins.includes("installed");
    const codeConfig = envValue(harness, "CODEX_CONFIG") || process.env.CODEX_CONFIG;
    const plugins = await readEnabledCodexPluginSkillRoots({ homePath: home, codeConfig, pluginsAllowed: pluginCapability });
    const pluginRoots: SkillRoot[] = plugins.map((plugin) => ({
      path: plugin.path, source: "plugin", identity: `plugin:${plugin.pluginId}:${plugin.version}`,
      sourceName: plugin.pluginName, sourceVersion: plugin.version
    }));
    for (const folder of workspaceFolders) {
      if (!path.isAbsolute(folder)) continue;
      const projectRoots = [".microlink/skills", ".agents/skills", ".codex/skills", ".microlink/codex/skills"];
      roots.push(...projectRoots.map((relative) => {
        const rootPath = path.resolve(folder, relative);
        return { path: rootPath, source: "workspace" as const, identity: `workspace:${rootPath}` };
      }));
    }
    return uniqueRoots([...roots, ...pluginRoots]);
  }

  const dshCwd = path.resolve(harness?.cwd || workspaceFolders[0] || homedir());
  const configuredSkills = await readDeepSeekFilesystemSkillConfig({
    dshHome: home,
    args: harness?.args ?? [],
    cwd: dshCwd,
    environment: harness?.env
  });
  const microlinkRoots = (root: SkillRoot) => root.identity === "microlink-bundled" || root.source === "microlink-plugin";
  if (!configuredSkills.enabled) return uniqueRoots(roots.filter(microlinkRoots));
  if (!configuredSkills.includeDefaultRoots) roots.splice(0, roots.length, ...roots.filter(microlinkRoots));
  if (configuredSkills.includeDefaultRoots) {
    const agentsHome = envValue(harness, "DSH_AGENTS_HOME") || process.env.DSH_AGENTS_HOME?.trim() || path.join(homedir(), ".agents");
    roots.push({ path: path.join(agentsHome, "skills"), source: "user", identity: `agents:${path.resolve(agentsHome)}` });
    for (const folder of workspaceFolders) {
      if (!path.isAbsolute(folder)) continue;
      const projectRoots = [".microlink/skills", ".dsh/skills", ".agents/skills", ".microlink/dsh/skills"];
      roots.push(...projectRoots.map((relative) => {
        const rootPath = path.resolve(folder, relative);
        return { path: rootPath, source: "workspace" as const, identity: `workspace:${rootPath}` };
      }));
    }
  }
  roots.push(...configuredSkills.customSkillDirs.map((entry) => {
    const rootPath = path.resolve(dshCwd, entry);
    return { path: rootPath, source: "provider" as const, identity: `custom:${rootPath}`, sourceName: "DeepSeek Harness custom Skill directory" };
  }));
  const bundledRoot = configuredSkills.bundledSkillDir;
  if (bundledRoot) {
    const rootPath = path.resolve(dshCwd, bundledRoot);
    roots.push({ path: rootPath, source: "provider", identity: `bundled:${rootPath}`, sourceName: "DeepSeek Harness bundled Skills" });
  }
  return uniqueRoots(roots);
}

function uniqueRoots(roots: SkillRoot[]): SkillRoot[] {
  return [...new Map(roots.map((root) => [`${root.source}:${root.identity}`, { ...root, path: path.resolve(root.path) }])).values()];
}

export async function discoverAgentSkills(input: {
  agents: AgentConfiguration[];
  harnesses: HarnessConfiguration[];
  userDataPath: string;
  workspaceFolders: string[];
}): Promise<AgentSkillDescriptor[]> {
  const harnessById = new Map(input.harnesses.map((harness) => [harness.id, harness]));
  const rootScans = new Map<string, Promise<FoundSkill[]>>();
  const skills = (await Promise.all(input.agents.map(async (agent) => {
    const roots = await rootsFor(agent, harnessById.get(agent.harnessId), input.userDataPath, input.workspaceFolders);
    return (await Promise.all(roots.map((root) => {
      const key = JSON.stringify([agent.harnessId, root]);
      let scan = rootScans.get(key);
      if (!scan) {
        scan = scanRoot(agent, root);
        rootScans.set(key, scan);
      }
      return scan.then((found) => found.map((skill) => skill.agentId === agent.id ? skill : { ...skill, agentId: agent.id }));
    }))).flat();
  }))).flat();
  const seenSkillGroupNames = new Set<string>();
  const uniqueSkills = skills.filter((skill) => {
    const groupId = frontMatter(skill.content, "microlink-mcp-group");
    if (!groupId) return true;
    const key = `${skill.agentId}\0${groupId}\0${skill.name.toLocaleLowerCase()}`;
    if (seenSkillGroupNames.has(key)) return false;
    seenSkillGroupNames.add(key);
    return true;
  });
  return uniqueSkills.map(({ directory: _directory, content: _content, ...descriptor }) => descriptor)
    .sort((a, b) => a.agentId.localeCompare(b.agentId) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export async function resolveAgentSkillInstructions(input: {
  agent: AgentConfiguration;
  harness?: HarnessConfiguration;
  userDataPath: string;
  workspaceFolders: string[];
  selections: AgentSkillSelection[];
  language: AppLanguage;
}): Promise<string[]> {
  return (await resolveAgentSkillDetails(input)).instructions;
}

export async function resolveAgentSkillDetails(input: {
  agent: AgentConfiguration;
  harness?: HarnessConfiguration;
  userDataPath: string;
  workspaceFolders: string[];
  selections: AgentSkillSelection[];
  language: AppLanguage;
}): Promise<{ instructions: string[]; mcpGroupIds: string[] }> {
  if (!input.selections.length) return { instructions: [], mcpGroupIds: [] };
  const roots = await rootsFor(input.agent, input.harness, input.userDataPath, input.workspaceFolders);
  const candidates = (await Promise.all(roots.map((root) => scanRoot(input.agent, root)))).flat();
  const resolved = await Promise.all(input.selections.map(async (selection) => {
    const skill = candidates.find((candidate) => candidate.id === selection.id);
    if (!skill || skill.contentHash !== selection.contentHash) throw new Error(`Selected Skill "${selection.id}" is missing or has changed. Refresh the Skill list and select it again.`);
    const referenceLabel = input.language === "zh-CN" ? "引用文件" : input.language === "ja" ? "参照ファイル" : "Referenced file";
    const omittedLabel = input.language === "zh-CN" ? "引用文件因超过大小限制而省略" : input.language === "ja" ? "サイズ制限を超えた参照ファイルを省略" : "Referenced file omitted because it exceeds the size limit";
    const unavailableLabel = input.language === "zh-CN" ? "引用文件不可用" : input.language === "ja" ? "参照ファイルを利用できません" : "Referenced file is unavailable";
    const supportingLabel = input.language === "zh-CN" ? "辅助资源（仍受 Agent 当前权限约束）" : input.language === "ja" ? "補助リソース（Agent の現在の権限が適用されます）" : "Supporting resource (Agent permissions still apply)";
    const references: string[] = [];
    for (const match of skill.content.matchAll(FILE_REFERENCE)) {
      const relative = decodeURIComponent(match[1].trim().split(/[?#]/, 1)[0]);
      if (!relative || path.isAbsolute(relative) || /^[a-z][a-z\d+.-]*:/i.test(relative)) continue;
      const target = path.resolve(skill.directory, relative);
      if (target !== skill.directory && !target.startsWith(`${skill.directory}${path.sep}`)) continue;
      try {
        const skillRoot = await realpath(skill.directory);
        const resolvedTarget = await realpath(target);
        if (!resolvedTarget.startsWith(`${skillRoot}${path.sep}`)) continue;
        if (TEXT_EXTENSIONS.has(path.extname(relative).toLowerCase())) {
          const data = await readFile(resolvedTarget);
          if (data.byteLength <= MAX_REFERENCE_BYTES) references.push(`\n\n--- ${referenceLabel}: ${relative} ---\n${data.toString("utf8")}`);
          else references.push(`\n\n--- ${omittedLabel}: ${relative} ---`);
        } else {
          references.push(`\n\n--- ${supportingLabel}: ${resolvedTarget} ---`);
        }
      } catch { references.push(`\n\n--- ${unavailableLabel}: ${relative} ---`); }
    }
    const skillLabel = input.language === "zh-CN" ? "技能" : input.language === "ja" ? "Skill" : "Skill";
    const groupId = frontMatter(skill.content, "microlink-mcp-group");
    return {
      instruction: `## ${skillLabel}: ${skill.name}\n\n${skill.content.replaceAll("{{microlink_plugin_directory}}", path.join(input.userDataPath, "plugins"))}${references.join("")}`,
      ...(groupId ? { groupId } : {})
    };
  }));
  return {
    instructions: resolved.map(({ instruction }) => instruction),
    mcpGroupIds: [...new Set(resolved.map(({ groupId }) => groupId).filter((id): id is string => Boolean(id)))]
  };
}
