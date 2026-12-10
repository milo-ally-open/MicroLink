import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { HarnessConfiguration, HarnessInstallationInfo } from "../../../../../shared/contracts/harness.ts";
import type { HarnessAdapter } from "../../AcpContracts.ts";
import type { ResolvedHarnessLaunch } from "../../../../../core/application/ports/HarnessInstallationPort.ts";
import type { NodeRuntime } from "../../../../utils/nodeRuntime.ts";
import { buildLaunchCommand, defaultPathDirectories, harnessSearchDirectories, resolveExecutable } from "../../../../utils/launchCommand.ts";
import { diagnosticError } from "../../../../utils/diagnosticLog.ts";
import { CodexAcpBridgeService, CODEX_ACP_BRIDGE_VERSION } from "../runtime/CodexAcpBridgeService.ts";
import { discoverCodexPath } from "../configuration/codexEnvironment.ts";
import { codexHarnessManifest } from "../manifest.ts";
import { resolveCodexHome } from "../authentication/codexAccountHome.ts";
import { windowsStoreCodexCliPath } from "./windowsStoreCodex.ts";

const SUPPORTED_VERSION = [0, 172, 0] as const;

export interface CodexHarnessAdapterOptions {
  userDataPath: string;
  applicationWorkingDirectory: string;
  nodeModulesPath?: string;
  runtime: NodeRuntime | null;
}

/** Codex-owned discovery, Store install lookup, ACP bridge and launch resolution. */
export class CodexHarnessAdapter implements HarnessAdapter {
  readonly manifest = codexHarnessManifest;
  private readonly bridge: CodexAcpBridgeService;
  private bridgeEntryPath: string | null = null;
  private readonly searchDirectories: string[];

  constructor(private readonly options: CodexHarnessAdapterOptions) {
    this.bridge = new CodexAcpBridgeService(options.nodeModulesPath);
    this.searchDirectories = createSearchDirectories();
  }

  async discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const account = resolveCodexHome(harness, this.options.userDataPath);
    try {
      const executablePath = await this.findExecutable();
      const base = { id: harness.id, accountHomePath: account.path, accountHomeSource: account.source, signedIn: existsSync(path.join(account.path, "auth.json")) } as const;
      if (!executablePath) return { ...base, state: "missing", detail: "Codex CLI was not found. Install Codex CLI or select its executable in the connection settings." };
      const version = await this.readVersion(harness, executablePath);
      this.bridgeEntryPath = await this.bridge.getInstalledEntry();
      if (!this.bridgeEntryPath) return {
        ...base, state: "bridgeMissing", source: "path", executablePath, ...(version ? { version } : {}),
        detail: "The packaged Codex ACP runtime is missing or incomplete. Reinstall VibeStudio from its installer."
      };
      const compatible = isSupportedVersion(version);
      return {
        ...base, state: "ready", source: "path", executablePath, ...(version ? { version } : {}), adapterVersion: CODEX_ACP_BRIDGE_VERSION,
        ...(compatible === undefined ? {} : { codexExecutableCompatible: compatible }),
        ...(!compatible && compatible !== undefined ? { detail: `Codex ${version} is outside the adapter's pinned ${SUPPORTED_VERSION.join(".")} compatibility line. ACP handshake will determine whether this installation works.` } : {})
      };
    } catch (error) {
      console.warn("Could not inspect the local Codex installation:", diagnosticError(error));
      return { id: harness.id, state: "unsupported", accountHomePath: account.path, accountHomeSource: account.source, signedIn: false, detail: "Local Codex installation detection failed. Retry the scan or select an executable manually." };
    }
  }

  resolveAutomaticLaunch(_harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null {
    if (installation.state !== "ready" || !installation.executablePath || !this.bridgeEntryPath || !this.options.runtime) return null;
    return {
      command: this.options.runtime.path,
      args: [this.bridgeEntryPath],
      executablePath: installation.executablePath,
      ...(installation.version ? { version: installation.version } : {}),
      env: { ...(this.options.runtime.source === "electron" ? { ELECTRON_RUN_AS_NODE: "1" } : {}), CODEX_PATH: installation.executablePath }
    };
  }

  private async findExecutable(): Promise<string | null> {
    const found = discoverCodexPath(this.searchDirectories.join(path.delimiter));
    if (found && existsSync(found)) return path.resolve(found);
    const resolved = resolveExecutable("codex", this.searchDirectories, homedir());
    if (resolved) return resolved;
    if (process.platform !== "win32") return null;
    const powershell = powershellPath();
    const query = "$packages = Get-AppxPackage -Name 'OpenAI.Codex*' | Where-Object { $_.Name -eq 'OpenAI.Codex' } | Select-Object Name, Version, InstallLocation; if ($packages) { ConvertTo-Json -Compress -InputObject $packages }";
    const output = await captureOutput(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], this.options.applicationWorkingDirectory, 5000);
    if (!output?.trim()) return null;
    try { const candidate = windowsStoreCodexCliPath(JSON.parse(output), existsSync); return candidate ? path.resolve(candidate) : null; }
    catch { return null; }
  }

  private async readVersion(harness: HarnessConfiguration, executablePath: string): Promise<string | undefined> {
    const resolution = buildLaunchCommand({ ...harness, command: executablePath, args: ["--version"] }, {
      searchDirectories: this.searchDirectories,
      baseDirectory: this.options.applicationWorkingDirectory,
      nodeRuntimePath: this.options.runtime?.path ?? null
    });
    if (!resolution.launch) return undefined;
    const output = await captureOutput(resolution.launch.command, resolution.launch.args, this.options.applicationWorkingDirectory, 5000, { ...process.env, ...resolution.launch.env }, resolution.launch.windowsVerbatimArguments);
    return output?.split(/\r?\n/, 1)[0].trim().slice(0, 120) || undefined;
  }
}

function createSearchDirectories(): string[] {
  const directories = [...harnessSearchDirectories([]), ...defaultPathDirectories()];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || homedir(), "AppData", "Local");
    directories.unshift(path.join(local, "Programs", "OpenAI", "Codex", "bin"));
  }
  return [...new Set(directories.map((directory) => path.resolve(directory)))];
}

function isSupportedVersion(version: string | undefined): boolean | undefined {
  if (!version) return undefined;
  const match = /(?:^|\s|v)(\d+)\.(\d+)\.(\d+)(?:\b|$)/i.exec(version);
  if (!match) return undefined;
  const actual = match.slice(1).map(Number);
  return actual[0] === SUPPORTED_VERSION[0] && actual[1] === SUPPORTED_VERSION[1] && actual[2] >= SUPPORTED_VERSION[2];
}

function powershellPath(): string {
  const root = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
  return path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

function captureOutput(command: string, args: string[], cwd: string, timeoutMs: number, env: NodeJS.ProcessEnv = process.env, windowsVerbatimArguments?: boolean): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    let child;
    try { child = spawn(command, args, { cwd, env, windowsHide: true, windowsVerbatimArguments, stdio: ["ignore", "pipe", "pipe"], shell: false }); }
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
