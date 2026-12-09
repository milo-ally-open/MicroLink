import { homedir } from "node:os";
import path from "node:path";
import type { AgentConfiguration } from "../../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration } from "../../../../../shared/contracts/harness.ts";
import { discoverMicroLinkPluginSkillRoots } from "../../../plugins/pluginManifest.ts";
import { resolveDshAccountHome } from "../authentication/dshAccountHome.ts";
import { readDeepSeekFilesystemSkillConfig } from "./dshInventory.ts";
import { uniqueHarnessSkillRoots, type HarnessSkillRoot } from "../../host/HarnessSkillRoot.ts";

function envValue(harness: HarnessConfiguration | undefined, name: string): string {
  const entry = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === name);
  return typeof entry?.[1] === "string" ? entry[1].trim() : "";
}

export async function dshSkillRoots(input: {
  agent: AgentConfiguration;
  harness?: HarnessConfiguration;
  userDataPath: string;
  workspaceFolders: string[];
}): Promise<HarnessSkillRoot[]> {
  const home = input.harness
    ? resolveDshAccountHome(input.harness, input.userDataPath).path
    : resolveDshAccountHome(undefined, input.userDataPath).path;
  const bundledMicroLinkSkills = typeof process.resourcesPath === "string"
    ? path.join(process.resourcesPath, "microlink-skills")
    : path.resolve(process.cwd(), "assets", "bundled-skills");
  const roots: HarnessSkillRoot[] = [
    { path: bundledMicroLinkSkills, source: "provider", identity: "microlink-bundled", sourceName: "MicroLink" },
    { path: path.join(home, "skills"), source: "user", identity: `user:${path.resolve(home)}` }
  ];
  const microLinkPluginRoots = await discoverMicroLinkPluginSkillRoots(input.userDataPath);
  roots.push(...microLinkPluginRoots.map((plugin) => ({
    path: plugin.path, source: "microlink-plugin" as const, identity: `microlink-plugin:${plugin.id}@${plugin.version}`,
    sourceName: plugin.name, sourceVersion: plugin.version
  })));

  const dshCwd = path.resolve(input.harness?.cwd || input.workspaceFolders[0] || homedir());
  const configuredSkills = await readDeepSeekFilesystemSkillConfig({
    dshHome: home, args: input.harness?.args ?? [], cwd: dshCwd, environment: input.harness?.env
  });
  const microlinkRoots = (root: HarnessSkillRoot) => root.identity === "microlink-bundled" || root.source === "microlink-plugin";
  if (!configuredSkills.enabled) return uniqueHarnessSkillRoots(roots.filter(microlinkRoots));
  if (!configuredSkills.includeDefaultRoots) roots.splice(0, roots.length, ...roots.filter(microlinkRoots));
  if (configuredSkills.includeDefaultRoots) {
    const agentsHome = envValue(input.harness, "DSH_AGENTS_HOME") || process.env.DSH_AGENTS_HOME?.trim() || path.join(homedir(), ".agents");
    roots.push({ path: path.join(agentsHome, "skills"), source: "user", identity: `agents:${path.resolve(agentsHome)}` });
    for (const folder of input.workspaceFolders) {
      if (!path.isAbsolute(folder)) continue;
      for (const relative of [".microlink/skills", ".dsh/skills", ".agents/skills", ".microlink/dsh/skills"]) {
        const rootPath = path.resolve(folder, relative);
        roots.push({ path: rootPath, source: "workspace", identity: `workspace:${rootPath}` });
      }
    }
  }
  roots.push(...configuredSkills.customSkillDirs.map((entry) => {
    const rootPath = path.resolve(dshCwd, entry);
    return { path: rootPath, source: "provider" as const, identity: `custom:${rootPath}`, sourceName: "DeepSeek Harness custom Skill directory" };
  }));
  if (configuredSkills.bundledSkillDir) {
    const rootPath = path.resolve(dshCwd, configuredSkills.bundledSkillDir);
    roots.push({ path: rootPath, source: "provider", identity: `bundled:${rootPath}`, sourceName: "DeepSeek Harness bundled Skills" });
  }
  return uniqueHarnessSkillRoots(roots);
}
