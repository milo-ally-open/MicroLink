import path from "node:path";
import { homedir } from "node:os";
import type { HarnessConfiguration } from "../../../../shared/contracts/harness";
import { resolveDshAccountHome } from "../common/harnessAccountHome.ts";

/** dsh resolves its data root from `$DSH_HOME`, defaulting to `~/.dsh`. */
export const DSH_HOME_ENV = "DSH_HOME";
/** Legacy MicroLink DSH home retained as a non-destructive fallback. */
export const DSH_HOME_DIRECTORY = "dsh-home";

function envValue(environment: NodeJS.ProcessEnv | Record<string, string> | undefined, name: string): string {
  if (!environment) return "";
  const entry = Object.entries(environment).find(([key]) => key.toUpperCase() === name);
  return entry?.[1]?.trim() ?? "";
}

export function resolveHarnessDshHome(harness: HarnessConfiguration | undefined, userDataPath: string): string {
  return resolveDshAccountHome(harness, userDataPath).path;
}

/** The user's standard dsh profile unless an inherited DSH_HOME overrides it. */
export function resolveUserDshHome(environment: NodeJS.ProcessEnv = process.env): string {
  const configured = envValue(environment, DSH_HOME_ENV);
  return configured ? path.resolve(configured) : path.join(homedir(), ".dsh");
}
