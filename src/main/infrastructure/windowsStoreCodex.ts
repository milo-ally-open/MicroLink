import path from "node:path";

export interface WindowsStorePackageInfo {
  Name?: unknown;
  Version?: unknown;
  InstallLocation?: unknown;
}

/**
 * Resolves the Codex CLI from the Store app package, ignoring the separate
 * CodexPrimaryRuntime packages which can have a newer package version but do
 * not contain the CLI executable.
 */
export function windowsStoreCodexCliPath(
  value: unknown,
  fileExists: (candidate: string) => boolean = () => false
): string | null {
  const entries = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
  const packages = entries
    .filter((entry): entry is WindowsStorePackageInfo => Boolean(entry) && typeof entry === "object")
    .filter((entry) => typeof entry.Name === "string" && entry.Name.toLocaleLowerCase() === "openai.codex")
    .filter((entry) => typeof entry.InstallLocation === "string" && entry.InstallLocation.trim())
    .sort((left, right) => compareVersions(String(right.Version ?? ""), String(left.Version ?? "")));

  for (const entry of packages) {
    const candidate = path.win32.join(String(entry.InstallLocation), "app", "resources", "codex.exe");
    if (fileExists(candidate)) return candidate;
  }
  return null;
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const rightParts = right.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}
