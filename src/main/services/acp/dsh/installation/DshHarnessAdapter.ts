import { existsSync, readdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessConfiguration, HarnessInstallationInfo } from "../../../../../shared/contracts/harness.ts";
import type { HarnessAdapter } from "../../AcpContracts.ts";
import type { ResolvedHarnessLaunch } from "../../../../../core/application/ports/HarnessInstallationPort.ts";
import type { NodeRuntime } from "../../../../utils/nodeRuntime.ts";
import { buildLaunchCommand, defaultPathDirectories, harnessSearchDirectories, resolveExecutable } from "../../../../utils/launchCommand.ts";
import { diagnosticError } from "../../../../utils/diagnosticLog.ts";
import { dshHarnessManifest } from "../manifest.ts";
import { resolveDshAccountHome } from "../authentication/dshAccountHome.ts";
import { deepSeekDesktopWindowsCliCandidates } from "./deepSeekDesktopPaths.ts";

export interface DshHarnessAdapterOptions {
  userDataPath: string;
  applicationWorkingDirectory: string;
  runtime: NodeRuntime | null;
}

/** DeepSeek Harness-owned desktop discovery and automatic process launch. */
export class DshHarnessAdapter implements HarnessAdapter {
  readonly manifest = dshHarnessManifest;
  private readonly searchDirectories: string[];

  constructor(private readonly options: DshHarnessAdapterOptions) {
    this.searchDirectories = createSearchDirectories();
  }

  async discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const account = resolveDshAccountHome(harness, this.options.userDataPath);
    try {
      const executablePath = await this.findExecutable();
      const base = { id: harness.id, accountHomePath: account.path, accountHomeSource: account.source, signedIn: existsSync(path.join(account.path, ".credentials.yaml")) } as const;
      if (!executablePath) return { ...base, state: "missing", detail: "DeepSeek Harness CLI was not found. Install DeepSeek Harness Desktop or select its dsh executable." };
      const resolution = buildLaunchCommand({ ...harness, command: executablePath, args: ["--version"] }, {
        searchDirectories: this.searchDirectories,
        baseDirectory: this.options.applicationWorkingDirectory,
        nodeRuntimePath: this.options.runtime?.path ?? null
      });
      const output = resolution.launch ? await captureOutput(resolution.launch.command, resolution.launch.args, {
        cwd: this.options.applicationWorkingDirectory,
        env: { ...process.env, ...resolution.launch.env },
        windowsVerbatimArguments: resolution.launch.windowsVerbatimArguments
      }, 5000) : undefined;
      const version = output?.split(/\r?\n/, 1)[0].trim().slice(0, 120) || undefined;
      return { ...base, state: "ready", source: isDesktopCliPath(executablePath) ? "desktop" : "path", executablePath, ...(version ? { version } : {}) };
    } catch (error) {
      console.warn("Could not inspect the local DeepSeek Harness installation:", diagnosticError(error));
      return { id: harness.id, state: "unsupported", accountHomePath: account.path, accountHomeSource: account.source, signedIn: false, detail: "Local installation detection failed. Retry the scan or select an executable manually." };
    }
  }

  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null {
    if (installation.state !== "ready" || !installation.executablePath) return null;
    const resolution = buildLaunchCommand({ ...harness, command: installation.executablePath }, {
      searchDirectories: this.searchDirectories,
      baseDirectory: harness.cwd || this.options.applicationWorkingDirectory,
      nodeRuntimePath: this.options.runtime?.path ?? null
    });
    if (!resolution.launch) return null;
    return { ...resolution.launch, executablePath: installation.executablePath, ...(installation.version ? { version: installation.version } : {}) };
  }

  private async findExecutable(): Promise<string | null> {
    const registeredLocations = process.platform === "win32" ? await this.findWindowsInstallLocations() : [];
    for (const candidate of deepSeekDesktopCandidates(registeredLocations)) if (existsSync(candidate)) return path.resolve(candidate);
    return resolveExecutable("dsh", this.searchDirectories, homedir());
  }

  private async findWindowsInstallLocations(): Promise<string[]> {
    const powershell = powershellPath();
    const query = [
      "$roots = @(",
      "  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
      "  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',",
      "  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'",
      ")",
      "$locations = @(Get-ItemProperty -Path $roots -ErrorAction SilentlyContinue |",
      "  Where-Object { $_.DisplayName -match '^DeepSeek Harness(?:\\s|$)' } |",
      "  ForEach-Object {",
      "    if ($_.InstallLocation) { $_.InstallLocation.Trim() }",
      "    elseif ($_.DisplayIcon) { ($_.DisplayIcon -replace ',\\d+$','').Trim([char]34) | Split-Path -Parent }",
      "  } | Where-Object { $_ })",
      "ConvertTo-Json -Compress -InputObject $locations"
    ].join("\n");
    const output = await captureOutput(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], { cwd: this.options.applicationWorkingDirectory, env: process.env }, 5000);
    if (!output?.trim()) return [];
    try {
      const parsed: unknown = JSON.parse(output);
      return (Array.isArray(parsed) ? parsed : [parsed]).filter((value): value is string => typeof value === "string" && value.trim().length > 0).map((value) => path.resolve(value.trim()));
    } catch { return []; }
  }
}

function createSearchDirectories(): string[] {
  const directories = [...harnessSearchDirectories([]), ...defaultPathDirectories()];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || homedir(), "AppData", "Local");
    const programFiles = process.env.ProgramFiles || "C:\\Program Files";
    directories.unshift(path.join(local, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin"));
    directories.unshift(path.join(programFiles, "DeepSeek Harness", "resources", "runtime", "cli", "bin"));
  }
  return [...new Set(directories.map((directory) => path.resolve(directory)))];
}

function deepSeekDesktopCandidates(registeredWindowsLocations: readonly string[] = []): string[] {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || homedir(), "AppData", "Local");
    const programFiles = process.env.ProgramFiles || "C:\\Program Files";
    return deepSeekDesktopWindowsCliCandidates(local, programFiles, registeredWindowsLocations);
  }
  if (process.platform === "darwin") {
    return ["/Applications", path.join(homedir(), "Applications")].flatMap((root) => {
      try { return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && /deepseek.*harness/i.test(entry.name)).map((entry) => path.join(root, entry.name, "Contents", "Resources", "runtime", "cli", "bin", "dsh")); }
      catch { return []; }
    });
  }
  return [];
}

function isDesktopCliPath(value: string): boolean { return /(?:resources|Resources)[\\/]runtime[\\/]cli[\\/]bin/i.test(value); }

function powershellPath(): string {
  const root = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
  return path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

function captureOutput(command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; windowsVerbatimArguments?: boolean }, timeoutMs: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    let child;
    try { child = spawn(command, args, { ...options, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], shell: false }); }
    catch { resolve(undefined); return; }
    const finish = (value?: string) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => { child.kill(); finish(); }, timeoutMs);
    timer.unref();
    child.stdout?.setEncoding("utf8"); child.stderr?.setEncoding("utf8");
    const append = (chunk: string) => { output = (output + chunk).slice(-2000); };
    child.stdout?.on("data", append); child.stderr?.on("data", append);
    child.once("error", () => finish()); child.once("close", (code) => finish(code === 0 ? output : undefined));
  });
}
