import path from "node:path";
import { existsSync, readdirSync, statSync } from "node:fs";
import type { HarnessConfiguration } from "../../shared/contracts/harness";

/**
 * A resolved spawn invocation. `windowsVerbatimArguments` is set when the
 * command has to go through cmd.exe, because Node would otherwise re-quote the
 * already quoted command line.
 */
export interface LaunchCommand {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
  /** Additional process variables required by an app-owned runtime launcher. */
  env?: NodeJS.ProcessEnv;
  /** Process working directory; empty means the ACP session workspace. */
  cwd?: string;
}

export interface LaunchResolution {
  launch: LaunchCommand | null;
  executablePath: string | null;
  /** Empty when the Harness can be launched. */
  error: string;
}

/** ACP servers installed by npm are `.cmd` shims on Windows and need a shell host. */
const WINDOWS_SCRIPT_EXTENSIONS = [".cmd", ".bat"];

export function isWindows(): boolean {
  return process.platform === "win32";
}

export function windowsCommandHost(): string {
  return process.env.ComSpec || path.join(process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
}

function windowsExtensions(): string[] {
  const declared = process.env.PATHEXT?.split(";").map((value) => value.trim()).filter(Boolean) ?? [];
  const extensions = declared.length ? declared : [".COM", ".EXE", ".BAT", ".CMD"];
  return [...new Set(extensions.map((extension) => extension.toLowerCase()))];
}

function isExecutableFile(candidate: string): boolean {
  try {
    return existsSync(candidate) && statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function candidateNames(command: string): string[] {
  if (!isWindows()) return [command];
  const extension = path.extname(command).toLowerCase();
  const withExtensions = windowsExtensions().map((candidate) => command + candidate);
  // A bare name must prefer real Windows launchers: npm's extensionless bin
  // shims are POSIX shell scripts and cannot be spawned by CreateProcess.
  if (!extension) return [...withExtensions, command];
  return [command, ...withExtensions];
}

/**
 * Resolves a configured command the way a shell would: absolute paths and paths
 * with separators are used directly, bare names are searched on PATH.
 */
export function resolveExecutable(command: string, searchDirectories: string[], baseDirectory: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  const hasSeparator = /[\\/]/.test(trimmed);
  if (path.isAbsolute(trimmed) || hasSeparator) {
    const base = path.isAbsolute(trimmed) ? trimmed : path.resolve(baseDirectory, trimmed);
    for (const candidate of candidateNames(base)) if (isExecutableFile(candidate)) return path.resolve(candidate);
    return null;
  }
  for (const directory of searchDirectories) {
    if (!directory) continue;
    for (const candidate of candidateNames(path.join(directory, trimmed))) {
      if (isExecutableFile(candidate)) return path.resolve(candidate);
    }
  }
  return null;
}

function quoteForCommandHost(value: string): string {
  if (/^[a-zA-Z0-9_./:\\-]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * cmd.exe strips the first and last quote of a `/c` command line, so a command
 * line that already starts with a quote has to be wrapped in another pair.
 */
function buildCommandHostLaunch(executablePath: string, args: string[]): LaunchCommand {
  const line = [executablePath, ...args].map(quoteForCommandHost).join(" ");
  const wrapped = line.startsWith('"') ? `"${line}"` : line;
  return { command: windowsCommandHost(), args: ["/d", "/s", "/c", wrapped], windowsVerbatimArguments: true };
}

function isNodeCommand(command: string): boolean {
  const name = path.basename(command.trim()).toLowerCase();
  return name === "node" || name === "node.exe";
}

/**
 * Turns a Harness configuration into a spawn invocation.
 *
 * `node` is intentionally special-cased: a Harness may be configured as
 * `node <entry.js>`, and that only works when a compatible runtime is present.
 */
export function buildLaunchCommand(
  harness: HarnessConfiguration,
  options: { searchDirectories: string[]; baseDirectory: string; nodeRuntimePath: string | null }
): LaunchResolution {
  const command = harness.command.trim();
  if (!command) {
    return { launch: null, executablePath: null, error: `Harness「${harness.name}」还没有配置启动命令。` };
  }
  if (isNodeCommand(command)) {
    // Respect explicit Node paths and a real Node installed on PATH. The
    // embedded Electron runtime is only a fallback for bare `node` commands;
    // replacing an explicit node.exe with Electron breaks Node addon/runtime
    // checks in Harness distributions.
    const configuredNodePath = resolveExecutable(command, options.searchDirectories, options.baseDirectory);
    const nodePath = configuredNodePath ?? options.nodeRuntimePath;
    if (!nodePath) {
      return {
        launch: null,
        executablePath: null,
        error: `Harness「${harness.name}」以 node 启动，但未找到 Node.js 24.22.3+ 或 26.13.1+ 运行时。请安装兼容版本，或把启动命令改成 Harness 自带的可执行文件。`
      };
    }
    const usesElectronRuntime = !configuredNodePath && path.resolve(nodePath) === path.resolve(process.execPath);
    return {
      launch: {
        command: nodePath,
        args: [...harness.args],
        ...(usesElectronRuntime ? { env: { ELECTRON_RUN_AS_NODE: "1" } } : {})
      },
      executablePath: nodePath,
      error: ""
    };
  }
  const executablePath = resolveExecutable(command, options.searchDirectories, options.baseDirectory);
  if (!executablePath) {
    return {
      launch: null,
      executablePath: null,
      error: `在 PATH 中未找到「${command}」。请先单独安装该 ACP 服务，或在 Harness 配置中填写完整路径。`
    };
  }
  const extension = path.extname(executablePath).toLowerCase();
  if (isWindows() && WINDOWS_SCRIPT_EXTENSIONS.includes(extension)) {
    return { launch: buildCommandHostLaunch(executablePath, harness.args), executablePath, error: "" };
  }
  return { launch: { command: executablePath, args: [...harness.args] }, executablePath, error: "" };
}

function directoriesUnder(parent: string, suffix: string): string[] {
  try {
    return readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(parent, entry.name, suffix));
  } catch {
    return [];
  }
}

/**
 * GUI launches often omit shell-initialized PATH entries. Add common package
 * manager locations on each OS while keeping the user's explicit PATH first.
 */
export function defaultPathDirectories(): string[] {
  const home = isWindows()
    ? process.env.USERPROFILE ?? process.env.HOME ?? ""
    : process.env.HOME ?? process.env.USERPROFILE ?? "";
  if (isWindows()) {
    const appData = process.env.APPDATA ?? (home ? path.join(home, "AppData", "Roaming") : "");
    const localAppData = process.env.LOCALAPPDATA ?? (home ? path.join(home, "AppData", "Local") : "");
    const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
    const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
    const voltaHome = process.env.VOLTA_HOME ?? (localAppData ? path.join(localAppData, "Volta") : "");
    return [
      appData ? path.join(appData, "npm") : "",
      localAppData ? path.join(localAppData, "Programs", "nodejs") : "",
      process.env.NVM_SYMLINK ?? "",
      process.env.NVM_HOME ?? "",
      voltaHome ? path.join(voltaHome, "bin") : "",
      localAppData ? path.join(localAppData, "pnpm") : "",
      home ? path.join(home, "scoop", "shims") : "",
      home ? path.join(home, "scoop", "apps", "nodejs", "current") : "",
      path.join(programFiles, "nodejs"),
      path.join(windowsRoot, "System32"),
      windowsRoot
    ].filter(Boolean);
  }

  if (!home) return [];
  const common = [
    path.join(home, ".local", "bin"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".volta", "bin"),
    path.join(home, ".asdf", "shims"),
    path.join(home, ".local", "share", "mise", "shims"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".nvm", "current", "bin"),
    ...directoriesUnder(path.join(home, ".nvm", "versions", "node"), "bin"),
    ...directoriesUnder(path.join(home, ".local", "share", "fnm", "node-versions"), path.join("installation", "bin"))
  ];

  if (process.platform === "darwin") {
    return [
      ...common,
      path.join(home, "Library", "pnpm"),
      ...directoriesUnder(path.join(home, "Library", "Application Support", "fnm", "node-versions"), path.join("installation", "bin")),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin"
    ];
  }

  return [
    ...common,
    path.join(home, "bin"),
    path.join(home, ".local", "share", "pnpm"),
    "/usr/local/sbin",
    "/usr/local/bin",
    "/usr/sbin",
    "/usr/bin",
    "/sbin",
    "/bin"
  ];
}

function splitPathValue(value: string | undefined): string[] {
  return (value ?? "").split(path.delimiter).map((entry) => entry.trim()).filter(Boolean);
}

function dedupeDirectories(directories: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const directory of directories) {
    if (!directory) continue;
    const key = isWindows() ? path.resolve(directory).toLowerCase() : path.resolve(directory);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(directory);
  }
  return result;
}

/**
 * Builds the environment for a Harness process. Harness-specific values win,
 * but PATH is merged rather than replaced so npm-installed launchers stay
 * discoverable even when VibeStudio was started outside a terminal.
 */
export function buildLaunchEnvironment(
  base: NodeJS.ProcessEnv,
  harness: HarnessConfiguration,
  extraPathDirectories: string[] = []
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...base };
  const harnessPathValue = Object.entries(harness.env).find(([key]) => key.toUpperCase() === "PATH")?.[1];
  const searchPath = dedupeDirectories([
    ...splitPathValue(harnessPathValue),
    ...extraPathDirectories,
    ...splitPathValue(base.PATH ?? base.Path),
    ...defaultPathDirectories()
  ]).join(path.delimiter);
  for (const [key, value] of Object.entries(harness.env)) {
    if (key.toUpperCase() === "PATH") continue;
    environment[key] = value;
  }
  if (searchPath) {
    // Keep exactly one PATH entry: duplicate case-variant keys (`Path` and
    // `PATH`) break consumers that build a case-sensitive environment map.
    for (const key of Object.keys(environment)) {
      if (key.toUpperCase() === "PATH" && key !== "PATH") delete environment[key];
    }
    environment.PATH = searchPath;
  }
  return environment;
}

/** PATH lookup order shared by launch resolution and the usage adapters. */
export function harnessSearchDirectories(extra: string[]): string[] {
  return dedupeDirectories([
    ...extra,
    ...splitPathValue(process.env.PATH ?? process.env.Path),
    ...defaultPathDirectories()
  ]);
}
