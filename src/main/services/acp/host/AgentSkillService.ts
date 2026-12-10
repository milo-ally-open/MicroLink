import { createHash } from "node:crypto";
import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import type { AgentConfiguration, AgentId } from "../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration } from "../../../../shared/contracts/harness.ts";
import type { AppLanguage } from "../../../../shared/contracts/application.ts";
import type { AgentSkillDescriptor, AgentSkillSelection } from "../../../../shared/contracts/skills.ts";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities.ts";
import { codexSkillRoots } from "../codex/skills/codexSkillRoots.ts";
import { dshSkillRoots } from "../dsh/skills/dshSkillRoots.ts";
import type { HarnessSkillRoot } from "./HarnessSkillRoot.ts";

interface FoundSkill extends AgentSkillDescriptor { directory: string; content: string }
const MAX_DEPTH = 6;
const MAX_SKILL_BYTES = 256 * 1024;
const MAX_REFERENCE_BYTES = 96 * 1024;
const FILE_REFERENCE = /\]\(([^)#]+)\)/gi;
const TEXT_EXTENSIONS = new Set([".md", ".txt", ".json", ".yaml", ".yml", ".toml", ".csv", ".xml"]);

function frontMatter(content: string, key: string): string {
  const block = /^---\s*\r?\n([\s\S]*?)\r?\n---/m.exec(content)?.[1] ?? "";
  return new RegExp(`^${key}:\\s*["']?([^\\r\\n"']+)["']?\\s*$`, "m").exec(block)?.[1]?.trim() ?? "";
}

function skillMcpGroup(content: string): string {
  return frontMatter(content, "vibe-studio-mcp-group") || frontMatter(content, "vibestudio-mcp-group");
}

function stableId(harnessId: string, root: HarnessSkillRoot, directory: string): string {
  return createHash("sha256").update(`${harnessId}\0${root.source}\0${root.identity}\0${path.relative(root.path, directory).replaceAll(path.sep, "/")}`).digest("hex");
}

async function readSkillFile(file: string): Promise<string | null> {
  try {
    const data = await readFile(file);
    return data.byteLength <= MAX_SKILL_BYTES ? data.toString("utf8") : null;
  } catch { return null; }
}

async function scanRoot(agent: AgentConfiguration, root: HarnessSkillRoot): Promise<FoundSkill[]> {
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
        sourceId: root.source === "plugin" || root.source === "provider" || root.source === "vibestudio-plugin" ? root.identity : undefined,
        sourceVersion: root.sourceVersion, directory, content
      });
      return;
    }
    await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => walk(path.join(directory, entry.name), depth + 1)));
  };
  await walk(root.path, 0);
  return found;
}

async function rootsFor(agent: AgentConfiguration, harness: HarnessConfiguration | undefined, userDataPath: string, workspaceFolders: string[]): Promise<HarnessSkillRoot[]> {
  const profile = capabilityProfileOf(agent.harnessProfile);
  if (profile === "codex") return codexSkillRoots({ agent, harness, userDataPath, workspaceFolders });
  if (profile === "deepseek") return dshSkillRoots({ agent, harness, userDataPath, workspaceFolders });
  return [];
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
    const groupId = skillMcpGroup(skill.content);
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
    const groupId = skillMcpGroup(skill.content);
    return {
      instruction: `## ${skillLabel}: ${skill.name}\n\n${skill.content.replaceAll("{{vibestudio_plugin_directory}}", path.join(input.userDataPath, "plugins"))}${references.join("")}`,
      ...(groupId ? { groupId } : {})
    };
  }));
  return {
    instructions: resolved.map(({ instruction }) => instruction),
    mcpGroupIds: [...new Set(resolved.map(({ groupId }) => groupId).filter((id): id is string => Boolean(id)))]
  };
}
