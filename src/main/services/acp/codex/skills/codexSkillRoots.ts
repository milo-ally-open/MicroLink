import path from "node:path";
import type { AgentConfiguration } from "../../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration } from "../../../../../shared/contracts/harness.ts";
import { discoverVibeStudioPluginSkillRoots } from "../../../plugins/pluginManifest.ts";
import { resolveCodexHome } from "../authentication/codexAccountHome.ts";
import { readEnabledCodexPluginSkillRoots } from "./codexInventory.ts";
import { uniqueHarnessSkillRoots, type HarnessSkillRoot } from "../../host/HarnessSkillRoot.ts";

function envValue(harness: HarnessConfiguration | undefined, name: string): string {
  const entry = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === name);
  return typeof entry?.[1] === "string" ? entry[1].trim() : "";
}

export async function codexSkillRoots(input: {
  agent: AgentConfiguration;
  harness?: HarnessConfiguration;
  userDataPath: string;
  workspaceFolders: string[];
}): Promise<HarnessSkillRoot[]> {
  const home = resolveCodexHome(input.harness, input.userDataPath).path;
  const bundled = typeof process.resourcesPath === "string"
    ? path.join(process.resourcesPath, "vibe-studio-skills")
    : path.resolve(process.cwd(), "assets", "bundled-skills");
  const roots: HarnessSkillRoot[] = [
    { path: bundled, source: "provider", identity: "vibestudio-bundled", sourceName: "VibeStudio" },
    { path: path.join(home, "skills"), source: "user", identity: `user:${path.resolve(home)}` }
  ];
  const pluginSkillRoots = await discoverVibeStudioPluginSkillRoots(input.userDataPath);
  roots.push(...pluginSkillRoots.map((plugin) => ({
    path: plugin.path, source: "vibestudio-plugin" as const, identity: `vibestudio-plugin:${plugin.id}@${plugin.version}`,
    sourceName: plugin.name, sourceVersion: plugin.version
  })));
  const pluginCapability = !input.agent.capabilities || input.agent.capabilities.mode !== "custom" || input.agent.capabilities.plugins.includes("installed");
  const codeConfig = envValue(input.harness, "CODEX_CONFIG") || process.env.CODEX_CONFIG;
  const plugins = await readEnabledCodexPluginSkillRoots({ homePath: home, codeConfig, pluginsAllowed: pluginCapability });
  roots.push(...plugins.map((plugin) => ({
    path: plugin.path, source: "plugin" as const, identity: `plugin:${plugin.pluginId}:${plugin.version}`,
    sourceName: plugin.pluginName, sourceVersion: plugin.version
  })));
  for (const folder of input.workspaceFolders) {
    if (!path.isAbsolute(folder)) continue;
    for (const relative of [".vibestudio/skills", ".agents/skills", ".codex/skills", ".vibestudio/codex/skills"]) {
      const rootPath = path.resolve(folder, relative);
      roots.push({ path: rootPath, source: "workspace", identity: `workspace:${rootPath}` });
    }
  }
  return uniqueHarnessSkillRoots(roots);
}
