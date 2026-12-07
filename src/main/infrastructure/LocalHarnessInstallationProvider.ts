import { existsSync, readdirSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessInstallationPort, ResolvedHarnessLaunch } from "../../core/application/ports/HarnessInstallationPort";
import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../shared/contracts/harness";
import { resolveCodexHome, resolveDshAccountHome } from "../services/acp/common/harnessAccountHome";
import { discoverCodexPath } from "../services/acp/codex/codexEnvironment";
import { CodexAcpBridgeService, CODEX_ACP_BRIDGE_VERSION } from "../services/acp/codex/CodexAcpBridgeService";
import { buildLaunchCommand, defaultPathDirectories, harnessSearchDirectories, resolveExecutable } from "../utils/launchCommand";
import type { NodeRuntime } from "../utils/nodeRuntime";
import { diagnosticError } from "../utils/diagnosticLog";
import { deepSeekDesktopWindowsCliCandidates } from "./deepSeekDesktopPaths";
import { resolveApplicationWorkingDirectory } from "./applicationWorkingDirectory";
import { windowsStoreCodexCliPath } from "./windowsStoreCodex";

const SUPPORTED_CODEX_VERSION = [0, 172, 0] as const;
const HARNESS_IDS: readonly HarnessId[] = ["codex", "deepseek"];

export interface LocalHarnessInstallationProviderOptions {
  userDataPath: string;
  applicationRoot: string;
  codexAcpNodeModulesPath?: string;
  runtime: NodeRuntime | null;
}

/** System discovery and launch resolution for the two bundled Harness adapters. */
export class LocalHarnessInstallationProvider implements HarnessInstallationPort {
  private readonly bridge: CodexAcpBridgeService;
  private bridgeEntryPath: string | null = null;
  private readonly searchDirectories: string[];
  private readonly runtime: NodeRuntime | null;
  private readonly applicationWorkingDirectory: string;

  constructor(private readonly options: LocalHarnessInstallationProviderOptions) {
    this.bridge = new CodexAcpBridgeService(options.codexAcpNodeModulesPath);
    this.searchDirectories = this.createSearchDirectories();
    this.runtime = options.runtime;
    this.applicationWorkingDirectory = resolveApplicationWorkingDirectory(options.applicationRoot);
  }

  harnessIds(): readonly HarnessId[] {
    return HARNESS_IDS;
  }

  async discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const account = harness.id === "codex"
      ? resolveCodexHome(harness, this.options.userDataPath)
      : resolveDshAccountHome(harness, this.options.userDataPath);
    try {
      if (harness.id === "codex") return await this.discoverCodex(harness, account.path, account.source);
      return await this.discoverDeepSeek(harness, account.path, account.source);
    } catch (error) {
      console.warn(`Could not inspect the local ${harness.name} installation:`, diagnosticError(error));
      return {
        id: harness.id,
        state: "unsupported",
        accountHomePath: account.path,
        accountHomeSource: account.source,
        signedIn: false,
        detail: "Local installation detection failed. Retry the scan or select an executable manually."
      };
    }
  }

  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null {
    if (installation.state !== "ready" || !installation.executablePath) return null;
    if (harness.id === "deepseek") {
      const resolution = buildLaunchCommand({ ...harness, command: installation.executablePath }, {
        searchDirectories: this.searchDirectories,
        baseDirectory: harness.cwd || this.applicationWorkingDirectory,
        nodeRuntimePath: this.runtime?.path ?? null
      });
      if (!resolution.launch) return null;
      return {
        ...resolution.launch,
        executablePath: installation.executablePath,
        ...(installation.version ? { version: installation.version } : {})
      };
    }

    if (!this.bridgeEntryPath || !this.runtime) return null;
    return {
      command: this.runtime.path,
      args: [this.bridgeEntryPath],
      executablePath: installation.executablePath,
      ...(installation.version ? { version: installation.version } : {}),
      env: {
        ...(this.runtime.source === "electron" ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
        CODEX_PATH: installation.executablePath
      }
    };
  }

  private async discoverCodex(harness: HarnessConfiguration, accountHomePath: string, accountHomeSource: HarnessInstallationInfo["accountHomeSource"]): Promise<HarnessInstallationInfo> {
    const executablePath = await this.findCodexExecutable();
    const base = { id: harness.id, accountHomePath, accountHomeSource, signedIn: existsSync(path.join(accountHomePath, "auth.json")) } as const;
    if (!executablePath) {
      return { ...base, state: "missing", detail: "Codex CLI was not found. Install Codex CLI or select its executable in the connection settings." };
    }

    const version = await this.readVersion(harness, executablePath);
    const bridgeEntryPath = await this.bridge.getInstalledEntry();
    this.bridgeEntryPath = bridgeEntryPath;
    if (!bridgeEntryPath) {
      return {
        ...base,
        state: "bridgeMissing",
        source: "path",
        executablePath,
        ...(version ? { version } : {}),
        detail: "The packaged Codex ACP runtime is missing or incomplete. Reinstall MicroLink from its installer."
      };
    }

    const codexVersionCompatible = isSupportedCodexVersion(version);
    return {
      ...base,
      state: "ready",
      source: "path",
      executablePath,
      ...(version ? { version } : {}),
      adapterVersion: CODEX_ACP_BRIDGE_VERSION,
      ...(codexVersionCompatible === undefined ? {} : { codexExecutableCompatible: codexVersionCompatible }),
      ...(!codexVersionCompatible && codexVersionCompatible !== undefined ? { detail: `Codex ${version} is outside the adapter's pinned ${SUPPORTED_CODEX_VERSION.join(".")} compatibility line. ACP handshake will determine whether this installation works.` } : {})
    };
  }

  private async discoverDeepSeek(harness: HarnessConfiguration, accountHomePath: string, accountHomeSource: HarnessInstallationInfo["accountHomeSource"]): Promise<HarnessInstallationInfo> {
    const executablePath = await this.findDeepSeekExecutable();
    const credentialsPath = path.join(accountHomePath, ".credentials.yaml");
    const base = { id: harness.id, accountHomePath, accountHomeSource, signedIn: existsSync(credentialsPath) } as const;
    if (!executablePath) {
      return { ...base, state: "missing", detail: "DeepSeek Harness CLI was not found. Install DeepSeek Harness Desktop or select its dsh executable." };
    }
    const version = await this.readVersion(harness, executablePath);
    return {
      ...base,
      state: "ready",
      source: isDesktopCliPath(executablePath) ? "desktop" : "path",
      executablePath,
      ...(version ? { version } : {})
    };
  }

  private async findCodexExecutable(): Promise<string | null> {
    const searchPath = this.searchDirectories.join(path.delimiter);
    const found = discoverCodexPath(searchPath);
    if (found && existsSync(found)) return path.resolve(found);
    const resolved = resolveExecutable("codex", this.searchDirectories, homedir());
    if (resolved) return resolved;
    return process.platform === "win32" ? this.findWindowsStoreCodex() : null;
  }

  private async findDeepSeekExecutable(): Promise<string | null> {
    const registeredLocations = process.platform === "win32"
      ? await this.findWindowsDeepSeekInstallLocations()
      : [];
    for (const candidate of deepSeekDesktopCandidates(registeredLocations)) {
      if (existsSync(candidate)) return path.resolve(candidate);
    }
    return resolveExecutable("dsh", this.searchDirectories, homedir());
  }

  private async findWindowsDeepSeekInstallLocations(): Promise<string[]> {
    const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
    const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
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
    const output = await captureOutput(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], {
      cwd: this.applicationWorkingDirectory,
      env: process.env,
      windowsHide: true
    }, 5000);
    if (!output?.trim()) return [];
    try {
      const parsed: unknown = JSON.parse(output);
      return (Array.isArray(parsed) ? parsed : [parsed])
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => path.resolve(value.trim()));
    } catch {
      return [];
    }
  }

  private async readVersion(harness: HarnessConfiguration, executablePath: string): Promise<string | undefined> {
    const resolution = buildLaunchCommand({ ...harness, command: executablePath, args: ["--version"] }, {
      searchDirectories: this.searchDirectories,
      baseDirectory: this.applicationWorkingDirectory,
      nodeRuntimePath: this.runtime?.path ?? null
    });
    if (!resolution.launch) return undefined;
    const output = await captureOutput(resolution.launch.command, resolution.launch.args, {
      cwd: this.applicationWorkingDirectory,
      env: { ...process.env, ...resolution.launch.env },
      windowsHide: true,
      windowsVerbatimArguments: resolution.launch.windowsVerbatimArguments
    }, 5000);
    return output?.split(/\r?\n/, 1)[0].trim().slice(0, 120) || undefined;
  }

  private async findWindowsStoreCodex(): Promise<string | null> {
    const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
    const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const query = "$packages = Get-AppxPackage -Name 'OpenAI.Codex*' | Where-Object { $_.Name -eq 'OpenAI.Codex' } | Select-Object Name, Version, InstallLocation; if ($packages) { ConvertTo-Json -Compress -InputObject $packages }";
    const output = await captureOutput(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], {
      cwd: this.applicationWorkingDirectory,
      env: process.env,
      windowsHide: true
    }, 5000);
    if (!output?.trim()) return null;
    try {
      const candidate = windowsStoreCodexCliPath(JSON.parse(output), existsSync);
      return candidate ? path.resolve(candidate) : null;
    } catch {
      return null;
    }
  }

  private createSearchDirectories(): string[] {
    const directories = [...harnessSearchDirectories([]), ...defaultPathDirectories()];
    if (process.platform === "win32") {
      const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || homedir(), "AppData", "Local");
      const programFiles = process.env.ProgramFiles || "C:\\Program Files";
      directories.unshift(path.join(local, "Programs", "OpenAI", "Codex", "bin"));
      directories.unshift(path.join(local, "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin"));
      directories.unshift(path.join(programFiles, "DeepSeek Harness", "resources", "runtime", "cli", "bin"));
    }
    return [...new Set(directories.map((directory) => path.resolve(directory)))];
  }
}

function deepSeekDesktopCandidates(registeredWindowsLocations: readonly string[] = []): string[] {
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || homedir(), "AppData", "Local");
    const programFiles = process.env.ProgramFiles || "C:\\Program Files";
    return deepSeekDesktopWindowsCliCandidates(local, programFiles, registeredWindowsLocations);
  }
  if (process.platform === "darwin") {
    const roots = ["/Applications", path.join(homedir(), "Applications")];
    return roots.flatMap((root) => {
      try {
        return readdirSync(root, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && /deepseek.*harness/i.test(entry.name))
          .map((entry) => path.join(root, entry.name, "Contents", "Resources", "runtime", "cli", "bin", "dsh"));
      } catch { return []; }
    });
  }
  return [];
}

function isDesktopCliPath(value: string): boolean {
  return /(?:resources|Resources)[\\/]runtime[\\/]cli[\\/]bin/i.test(value);
}

function isSupportedCodexVersion(version: string | undefined): boolean | undefined {
  if (!version) return undefined;
  const match = /(?:^|\s|v)(\d+)\.(\d+)\.(\d+)(?:\b|$)/i.exec(version);
  if (!match) return undefined;
  const actual = match.slice(1).map(Number);
  const [major, minor, patch] = SUPPORTED_CODEX_VERSION;
  return actual[0] === major && actual[1] === minor && actual[2] >= patch;
}

function captureOutput(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; windowsHide?: boolean; windowsVerbatimArguments?: boolean },
  timeoutMs: number
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"], shell: false });
    } catch {
      resolve(undefined);
      return;
    }
    const finish = (value?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(undefined);
    }, timeoutMs);
    timer.unref();
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    const append = (chunk: string) => { output = (output + chunk).slice(-2000); };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    child.once("error", () => finish(undefined));
    child.once("close", (code) => finish(code === 0 ? output : undefined));
  });
}
