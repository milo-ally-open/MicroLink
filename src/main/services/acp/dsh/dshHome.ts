import path from "node:path";
import { homedir } from "node:os";
import type { HarnessConfiguration } from "../../../../shared/types";

/** dsh resolves its data root from `$DSH_HOME`, defaulting to `~/.dsh`. */
export const DSH_HOME_ENV = "DSH_HOME";
/** Directory under MicroLink's user data that holds this app's own dsh state. */
export const DSH_HOME_DIRECTORY = "dsh-home";

function envValue(environment: NodeJS.ProcessEnv | Record<string, string> | undefined, name: string): string {
  if (!environment) return "";
  const entry = Object.entries(environment).find(([key]) => key.toUpperCase() === name);
  return entry?.[1]?.trim() ?? "";
}

/**
 * The dsh home an Agent must use. A Harness-level `DSH_HOME` wins, so a user can
 * point MicroLink at an existing installation; otherwise MicroLink keeps its own
 * home beside its database, mirroring how `CODEX_HOME` is isolated.
 */
export function resolveHarnessDshHome(harness: HarnessConfiguration | undefined, userDataPath: string): string {
  const configured = envValue(harness?.env, DSH_HOME_ENV);
  return configured ? path.resolve(configured) : path.join(userDataPath, DSH_HOME_DIRECTORY);
}

/** The user's own dsh home, used only as the one-time credential source. */
export function resolveUserDshHome(environment: NodeJS.ProcessEnv = process.env): string {
  const configured = envValue(environment, DSH_HOME_ENV);
  return configured ? path.resolve(configured) : path.join(homedir(), ".dsh");
}
