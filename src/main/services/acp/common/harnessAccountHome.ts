import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessAccountHomeSource, HarnessConfiguration } from "../../../../shared/contracts/harness";

export interface HarnessAccountHome {
  path: string;
  source: HarnessAccountHomeSource;
}

function configuredValue(harness: HarnessConfiguration | undefined, name: string): string {
  const entry = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === name);
  return typeof entry?.[1] === "string" ? entry[1].trim() : "";
}

function directoryExists(value: string): boolean {
  try { return statSync(value).isDirectory(); }
  catch { return false; }
}

function hasFile(directory: string, filename: string): boolean {
  return existsSync(path.join(directory, filename));
}

function resolveHome(
  harness: HarnessConfiguration | undefined,
  userDataPath: string,
  variable: "CODEX_HOME" | "DSH_HOME",
  legacyDirectory: string,
  accountMarker: string
): HarnessAccountHome {
  const configured = configuredValue(harness, variable);
  if (configured) return { path: path.resolve(configured), source: "harness-setting" };

  const inherited = process.env[variable]?.trim();
  if (inherited) return { path: path.resolve(inherited), source: "environment" };

  const standardHome = path.join(homedir(), variable === "CODEX_HOME" ? ".codex" : ".dsh");
  const legacyHome = path.join(userDataPath, legacyDirectory);
  // Prefer whichever existing profile contains the account marker. This keeps
  // old MicroLink sign-ins usable without copying or rewriting credentials.
  if (hasFile(standardHome, accountMarker)) return { path: standardHome, source: "user-profile" };
  if (hasFile(legacyHome, accountMarker)) return { path: legacyHome, source: "microlink-legacy" };
  if (directoryExists(standardHome)) return { path: standardHome, source: "user-profile" };
  if (directoryExists(legacyHome)) return { path: legacyHome, source: "microlink-legacy" };
  return { path: standardHome, source: "user-profile" };
}

export function resolveCodexHome(harness: HarnessConfiguration | undefined, userDataPath: string): HarnessAccountHome {
  return resolveHome(harness, userDataPath, "CODEX_HOME", "codex-home", "auth.json");
}

export function resolveDshAccountHome(harness: HarnessConfiguration | undefined, userDataPath: string): HarnessAccountHome {
  return resolveHome(harness, userDataPath, "DSH_HOME", "dsh-home", ".credentials.yaml");
}
