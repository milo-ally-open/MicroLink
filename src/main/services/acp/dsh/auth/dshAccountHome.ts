import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessAccountHomeSource, HarnessConfiguration } from "../../../../../shared/contracts/harness.ts";

export interface DshAccountHome { path: string; source: HarnessAccountHomeSource }

export const DSH_HOME_ENV = "DSH_HOME";
export const DSH_HOME_DIRECTORY = "dsh-home";

export function resolveDshAccountHome(harness: HarnessConfiguration | undefined, userDataPath: string): DshAccountHome {
  const configured = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
  if (configured) return { path: path.resolve(configured), source: "harness-setting" };
  const inherited = process.env.DSH_HOME?.trim();
  if (inherited) return { path: path.resolve(inherited), source: "environment" };
  const standardHome = path.join(homedir(), ".dsh");
  const legacyHome = path.join(userDataPath, "dsh-home");
  if (existsSync(path.join(standardHome, ".credentials.yaml"))) return { path: standardHome, source: "user-profile" };
  if (existsSync(path.join(legacyHome, ".credentials.yaml"))) return { path: legacyHome, source: "microlink-legacy" };
  if (isDirectory(standardHome)) return { path: standardHome, source: "user-profile" };
  if (isDirectory(legacyHome)) return { path: legacyHome, source: "microlink-legacy" };
  return { path: standardHome, source: "user-profile" };
}

export function resolveHarnessDshHome(harness: HarnessConfiguration | undefined, userDataPath: string): string {
  return resolveDshAccountHome(harness, userDataPath).path;
}

export function resolveUserDshHome(environment: NodeJS.ProcessEnv = process.env): string {
  const configured = Object.entries(environment).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
  return configured ? path.resolve(configured) : path.join(homedir(), ".dsh");
}

function isDirectory(value: string): boolean {
  try { return statSync(value).isDirectory(); } catch { return false; }
}
