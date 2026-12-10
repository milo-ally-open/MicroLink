import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessAccountHomeSource, HarnessConfiguration } from "../../../../../shared/contracts/harness.ts";

export interface CodexAccountHome { path: string; source: HarnessAccountHomeSource }

export function resolveCodexHome(harness: HarnessConfiguration | undefined, userDataPath: string): CodexAccountHome {
  const configured = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === "CODEX_HOME")?.[1]?.trim();
  if (configured) return { path: path.resolve(configured), source: "harness-setting" };
  const inherited = process.env.CODEX_HOME?.trim();
  if (inherited) return { path: path.resolve(inherited), source: "environment" };
  const standardHome = path.join(homedir(), ".codex");
  const legacyHome = path.join(userDataPath, "codex-home");
  if (existsSync(path.join(standardHome, "auth.json"))) return { path: standardHome, source: "user-profile" };
  if (existsSync(path.join(legacyHome, "auth.json"))) return { path: legacyHome, source: "vibestudio-legacy" };
  if (isDirectory(standardHome)) return { path: standardHome, source: "user-profile" };
  if (isDirectory(legacyHome)) return { path: legacyHome, source: "vibestudio-legacy" };
  return { path: standardHome, source: "user-profile" };
}

function isDirectory(value: string): boolean {
  try { return statSync(value).isDirectory(); } catch { return false; }
}
