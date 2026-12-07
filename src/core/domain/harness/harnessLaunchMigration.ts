import path from "node:path";
import type { HarnessConfiguration, HarnessId } from "../../../shared/contracts/harness.ts";
import { defaultHarnessConfigurations } from "./HarnessConfiguration.ts";

export interface HarnessLaunchMigrationBackup {
  id: HarnessId;
  reason: "legacy-codex-npm-bridge" | "legacy-deepseek-npm-cli";
  previousConfiguration: HarnessConfiguration;
}

export function isLegacyCodexNpmBridge(harness: HarnessConfiguration): boolean {
  if (harness.id !== "codex" || harness.launchMode !== "manual" || harness.args.length !== 1) return false;
  const commandName = path.win32.basename(harness.command.replaceAll("/", "\\")).toLocaleLowerCase();
  if (commandName !== "node" && commandName !== "node.exe") return false;
  const entry = harness.args[0].replaceAll("\\", "/");
  return /(?:^|\/)node_modules\/@agentclientprotocol\/codex-acp\/dist\/index\.(?:mjs|js)$/i.test(entry);
}

/** Recognizes only the former default npm-installed DSH CLI launch shape. */
export function isLegacyDeepSeekNpmCli(harness: HarnessConfiguration): boolean {
  if (harness.id !== "deepseek" || harness.launchMode !== "manual") return false;
  const commandName = path.win32.basename(harness.command.replaceAll("/", "\\")).toLocaleLowerCase();
  if (commandName !== "node" && commandName !== "node.exe") return false;
  const entry = harness.args[0].replaceAll("\\", "/");
  const defaultProfile = /(?:^|\/)node_modules\/@deepseek-ai\/dsh\/lib\/bin\.(?:mjs|js)$/i.test(entry) &&
    harness.args[1] === "--profile" && harness.args[2] === "acp";
  if (!defaultProfile) return false;
  if (harness.args.length === 3) return true;
  if (harness.args.length !== 5 || harness.args[3] !== "--patch") return false;
  const patchName = path.win32.basename(harness.args[4].replaceAll("/", "\\"));
  return /^dsh-acp-.+\.user\.patch\.yml$/i.test(patchName) || /^dsh-acp\.patch\.yml$/i.test(patchName);
}

export function applyKnownLegacyLaunchMigrations(harnesses: HarnessConfiguration[]): {
  harnesses: HarnessConfiguration[];
  migrations: HarnessLaunchMigrationBackup[];
} {
  const defaults = new Map(defaultHarnessConfigurations().map((harness) => [harness.id, harness]));
  const migrations: HarnessLaunchMigrationBackup[] = [];
  const migratedHarnesses = harnesses.map((harness) => {
    const reason = isLegacyCodexNpmBridge(harness)
      ? "legacy-codex-npm-bridge"
      : isLegacyDeepSeekNpmCli(harness) ? "legacy-deepseek-npm-cli" : undefined;
    if (!reason) return harness;
    const fallback = defaults.get(harness.id);
    if (!fallback) return harness;
    migrations.push({ id: harness.id, reason, previousConfiguration: { ...harness, args: [...harness.args], env: { ...harness.env } } });
    const { verification: _staleVerification, ...configuration } = harness;
    return {
      ...configuration,
      command: fallback.command,
      args: [...fallback.args],
      launchMode: "auto" as const
    };
  });
  return { harnesses: migratedHarnesses, migrations };
}
