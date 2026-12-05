import path from "node:path";
import type { ExtensionInventory, HarnessConfiguration } from "../../../../shared/contracts/harness";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities";
import { readCodexMcpServers, readCodexPlugins, readCodexSkills } from "../codex/codexInventory";
import { readDeepSeekProfileBundles } from "../dsh/dshInventory";

export interface ExtensionInventoryOptions {
  harnesses: HarnessConfiguration[];
  codexHomePath: string;
  /** The dsh home the DeepSeek Harness actually uses. */
  deepseekHome: () => string;
}

/**
 * Reads each capability profile's own inventory once, then labels it per
 * Harness. Unknown profiles offer nothing here: their extensions are the
 * Harness's own business.
 */
export async function collectExtensionInventory(options: ExtensionInventoryOptions): Promise<ExtensionInventory> {
  const usesCodex = options.harnesses.some((harness) => capabilityProfileOf(harness.capabilityProfile) === "codex");
  const usesDeepSeek = options.harnesses.some((harness) => capabilityProfileOf(harness.capabilityProfile) === "deepseek");
  if (!usesCodex && !usesDeepSeek) return {};

  const codexSkills = usesCodex ? await readCodexSkills(path.join(options.codexHomePath, "skills")) : [];
  const codexPlugins = usesCodex ? await readCodexPlugins(path.join(options.codexHomePath, "plugins", "cache")) : [];
  const codexMcpServers = usesCodex ? await readCodexMcpServers(options.codexHomePath) : [];
  const deepseekPlugins = usesDeepSeek ? await readDeepSeekProfileBundles(options.deepseekHome()) : [];

  const inventory: ExtensionInventory = {};
  for (const harness of options.harnesses) {
    const profile = capabilityProfileOf(harness.capabilityProfile);
    if (profile === "codex") {
      inventory[harness.id] = {
        mcpServers: codexMcpServers,
        skills: codexSkills,
        plugins: codexPlugins,
        notes: {
          mcpServers: codexMcpServers.length ? "codexMcpSource" : "codexMcpEmpty",
          skills: codexSkills.length ? "codexSkillsSource" : "codexSkillsEmpty",
          plugins: codexPlugins.length ? "codexPluginsSource" : "codexPluginsEmpty"
        }
      };
    } else if (profile === "deepseek") {
      inventory[harness.id] = {
        mcpServers: [],
        skills: [],
        plugins: deepseekPlugins,
        notes: {
          mcpServers: "deepseekMcpSource",
          skills: "deepseekSkillsUnavailable",
          plugins: deepseekPlugins.length ? "deepseekProfileBundles" : "deepseekPluginsEmpty"
        }
      };
    }
  }
  return inventory;
}
