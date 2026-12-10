import path from "node:path";
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { defaultPathDirectories } from "./launchCommand";

export interface NodeRuntime {
  path: string;
  version: string;
  source: "electron" | "bundled" | "path";
}

function supportsHarness(version: string): boolean {
  const [major, minor, patch] = version.replace(/^v/, "").split(".").map(Number);
  return (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))) ||
    (major === 26 && (minor > 13 || (minor === 13 && patch >= 1))) || major > 26;
}

function probe(candidate: string): NodeRuntime | null {
  if (!existsSync(candidate)) return null;
  const result = spawnSync(candidate, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
    windowsHide: true
  });
  const version = result.stdout?.trim() ?? "";
  return result.status === 0 && supportsHarness(version) ? { path: candidate, version, source: "path" } : null;
}

export function findNodeRuntime(): NodeRuntime | null {
  const binary = process.platform === "win32" ? "node.exe" : "node";
  // Electron already ships a Node runtime. Prefer it so a normal VibeStudio
  // installation does not need a second, separately packaged Node.js tree.
  const electronVersion = process.versions.node;
  if (supportsHarness(electronVersion)) return { path: process.execPath, version: electronVersion, source: "electron" };

  const candidates = [
    ...(process.env.VIBESTUDIO_NODE_RUNTIME ? [process.env.VIBESTUDIO_NODE_RUNTIME] : []),
    ...[
      ...(process.env.PATH ?? process.env.Path ?? "").split(path.delimiter),
      ...defaultPathDirectories()
    ].filter(Boolean).map((directory) => path.join(directory, binary))
  ];

  if (process.platform === "win32") {
    const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
    const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const query = "$runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1; if ($runtime) { Join-Path $runtime.InstallLocation 'dependencies\\node\\bin\\node.exe' }";
    const result = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], {
      encoding: "utf8",
      timeout: 10000,
      windowsHide: true
    });
    if (result.status === 0 && result.stdout?.trim()) candidates.push(result.stdout.trim());
  }

  for (const candidate of new Set(candidates)) {
    const runtime = probe(candidate);
    if (runtime) return { ...runtime, source: "path" };
  }
  return null;
}
