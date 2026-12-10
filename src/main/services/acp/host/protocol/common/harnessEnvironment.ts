import path from "node:path";
import type { AgentCapabilitySettings, AgentPermissionProfile, ReasoningEffort } from "../../../../../../shared/contracts/agent.ts";
import type { HarnessCapabilityProfile, HarnessConfiguration } from "../../../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../../../shared/agentCapabilities.ts";
import { buildLaunchEnvironment } from "../../../../../utils/launchCommand.ts";
import { applyCodexEnvironment } from "../../../codex/index.ts";
import { applyDeepSeekEnvironment } from "../../../dsh/index.ts";

/** The per-Agent settings a capability profile may turn into environment variables. */
export interface AgentEnvironmentSettings {
  model?: string;
  reasoningEffort?: ReasoningEffort;
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}

export interface HarnessEnvironmentContext {
  runtimePath: string | null;
  codexHomePath: string;
  codexTempPath: string;
  defaultDshHomePath: string;
}

/** A Harness that has not been saved yet still needs a launch environment. */
function emptyHarness(profile: HarnessCapabilityProfile): HarnessConfiguration {
  return { id: profile, name: profile === "codex" ? "Codex" : "DeepSeek Harness", description: "", command: "", args: [], cwd: "", env: {}, capabilityProfile: profile, launchMode: "manual", builtIn: true };
}

/**
 * Environment for a Harness process: the Harness configuration supplies base
 * values and PATH entries, then its capability profile adds the vendor variables
 * that Harness needs to honor VibeStudio's per-Agent settings. A connectivity test
 * passes no Agent, so it runs with the defaults a new Agent would get.
 */
export function buildHarnessEnvironment(
  harness: HarnessConfiguration | undefined,
  agent: AgentEnvironmentSettings | undefined,
  context: HarnessEnvironmentContext
): NodeJS.ProcessEnv {
  const profile = capabilityProfileOf(harness?.capabilityProfile);
  const environment = buildLaunchEnvironment(process.env, harness ?? emptyHarness(profile), context.runtimePath ? [path.dirname(context.runtimePath)] : []);
  if (profile === "codex") applyCodexEnvironment(environment, agent, { homePath: context.codexHomePath, tempPath: context.codexTempPath });
  if (profile === "deepseek") applyDeepSeekEnvironment(environment, harness, agent, { defaultHomePath: context.defaultDshHomePath });
  return environment;
}
