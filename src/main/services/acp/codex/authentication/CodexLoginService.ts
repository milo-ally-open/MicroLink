import { existsSync } from "node:fs";
import path from "node:path";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CodexLoginStartResult, CodexLoginState, HarnessConfiguration, HarnessId } from "../../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../../shared/agentCapabilities.ts";
import { buildLaunchCommand } from "../../../../utils/launchCommand.ts";
import { captureStderrTail, spawnLoginProcess, terminateLoginProcess } from "../../host/protocol/common/loginProcess.ts";
import { resolveCodexHome } from "./codexAccountHome.ts";
import { parseCodexLogin, stripAnsi } from "./codexLogin.ts";

/** A Codex CLI device-code login waiting for the user to authorize it. */
interface RunningLogin {
  child: ChildProcessWithoutNullStreams;
  url?: string;
  code?: string;
  signedIn: boolean;
  updatedAt?: number;
  error?: string;
  timeout: NodeJS.Timeout | null;
}

export interface CodexLoginOptions {
  appRoot: string;
  userDataPath: string;
  codexHomePath: string;
  /** Working directory for a Harness that does not configure one. */
  fallbackCwd: () => string;
  environment: (harness: HarnessConfiguration) => NodeJS.ProcessEnv;
  searchDirectories: string[];
  nodeRuntimePath: string | null;
}

const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
/** The device-code banner is short; this only guards against a chatty CLI. */
const OUTPUT_LIMIT = 64_000;

/**
 * Codex sign-in always starts a fresh device-code flow through the Codex CLI,
 * so the button opens a browser window even when the account is already
 * connected. The ACP `authenticate` method returns silently in that case, which
 * made the previous button look dead.
 */
export class CodexLoginService {
  private readonly logins = new Map<HarnessId, RunningLogin>();

  constructor(private readonly options: CodexLoginOptions) {}

  async start(harness: HarnessConfiguration): Promise<CodexLoginStartResult> {
    if (harness.cwd && !existsSync(harness.cwd)) throw new Error(`Harness 的工作目录不存在：${harness.cwd}`);
    this.cancel(harness.id);

    const environment = this.options.environment(harness);
    const configuredCommand = environment.CODEX_PATH?.trim() || "codex";
    const javascriptEntry = /\.(?:c|m)?js$/i.test(configuredCommand);
    const loginCommand = javascriptEntry ? "node" : configuredCommand;
    const loginArgs = javascriptEntry
      ? [configuredCommand, "login", "--device-auth"]
      : ["login", "--device-auth"];
    const resolution = buildLaunchCommand({ ...harness, command: loginCommand, args: loginArgs }, this.launchOptions(harness, this.options.nodeRuntimePath));
    if (!resolution.launch) {
      throw new Error(`Could not resolve the Codex CLI: ${resolution.error} Install Codex and retry, or set CODEX_PATH in the Harness environment.`);
    }
    const launch = resolution.launch;
    if (harness.cwd) launch.cwd = harness.cwd;

    const child = spawnLoginProcess(launch, { cwd: this.options.fallbackCwd(), env: environment });
    const stderr = captureStderrTail(child);
    const entry: RunningLogin = { child, signedIn: false, timeout: null };
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer = (buffer + chunk).slice(-OUTPUT_LIMIT);
      const parsed = parseCodexLogin(buffer);
      if (parsed.code && entry.code !== parsed.code) entry.code = parsed.code;
      if (!entry.url && parsed.url) entry.url = parsed.url;
    });
    child.once("error", (error) => {
      if (this.logins.get(harness.id) !== entry) return;
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.error = error.message;
    });
    child.once("close", (code) => {
      if (this.logins.get(harness.id) !== entry) return;
      if (entry.timeout) clearTimeout(entry.timeout);
      if (code === 0) {
        entry.signedIn = true;
        entry.updatedAt = Date.now();
      } else {
        entry.error = `Codex 登录未完成${code === null ? "" : `（退出码 ${code}）`}${stderr() ? `：${stripAnsi(stderr())}` : ""}`;
      }
    });
    entry.timeout = setTimeout(() => {
      if (this.logins.get(harness.id) !== entry) return;
      entry.error = "Codex 登录超时，请重新开始。";
      terminateLoginProcess(child);
    }, LOGIN_TIMEOUT_MS);
    this.logins.set(harness.id, entry);
    // The in-app browser loads `url` as soon as the CLI prints it; the code
    // follows through the state poll so the card can show it.
    return { started: true };
  }

  state(harness: HarnessConfiguration | undefined): CodexLoginState {
    const entry = harness ? this.logins.get(harness.id) : undefined;
    const signedIn = harness ? this.hasStoredGrant(harness) : false;
    if (!entry) return { running: false, signedIn };
    return {
      running: entry.child.exitCode === null,
      signedIn: entry.signedIn || signedIn,
      ...(entry.url ? { url: entry.url } : {}),
      ...(entry.code ? { code: entry.code } : {}),
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
      ...(entry.error ? { error: entry.error } : {})
    };
  }

  cancel(harnessId: HarnessId): void {
    const entry = this.logins.get(harnessId);
    if (!entry) return;
    this.logins.delete(harnessId);
    if (entry.timeout) clearTimeout(entry.timeout);
    terminateLoginProcess(entry.child);
  }

  dispose(): void {
    for (const harnessId of [...this.logins.keys()]) this.cancel(harnessId);
  }

  /** `auth.json` in the Harness Codex home is Codex's own signed-in marker. */
  private hasStoredGrant(harness: HarnessConfiguration): boolean {
    if (capabilityProfileOf(harness.capabilityProfile) !== "codex") return false;
    const home = resolveCodexHome(harness, this.options.userDataPath).path || this.options.codexHomePath;
    return existsSync(path.join(home, "auth.json"));
  }

  private launchOptions(harness: HarnessConfiguration, runtime: string | null) {
    return {
      searchDirectories: this.options.searchDirectories,
      baseDirectory: harness.cwd || this.options.appRoot,
      nodeRuntimePath: runtime
    };
  }
}
