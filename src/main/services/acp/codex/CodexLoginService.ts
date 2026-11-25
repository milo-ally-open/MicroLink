import { existsSync } from "node:fs";
import path from "node:path";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CodexLoginStartResult, CodexLoginState, HarnessConfiguration, HarnessId } from "../../../../shared/types";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities";
import { buildLaunchCommand } from "../../../utils/launchCommand";
import { captureStderrTail, spawnLoginProcess, terminateLoginProcess } from "../common/loginProcess";
import { parseCodexLogin, stripAnsi } from "./codexLogin";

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
  /** Install tree that may ship a Codex CLI copy. */
  adapterRoot: string;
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
    const runtime = this.options.nodeRuntimePath;
    // Prefer the bundled adapter copy; fall back to the CLI the Harness resolved.
    const bundledEntry = path.join(this.options.adapterRoot, "node_modules", "@openai", "codex", "bin", "codex.js");
    const external = environment.CODEX_PATH && existsSync(environment.CODEX_PATH) ? environment.CODEX_PATH : "";
    const resolution = runtime && existsSync(bundledEntry)
      ? buildLaunchCommand({ ...harness, command: "node", args: [bundledEntry, "login", "--device-auth"] }, this.launchOptions(harness, runtime))
      : external
        ? buildLaunchCommand({ ...harness, command: external, args: ["login", "--device-auth"] }, this.launchOptions(harness, runtime))
        : null;
    if (!resolution) throw new Error("找不到 Codex CLI，无法开始登录。请确认 Codex 已安装，或在 Harness 环境变量中设置 CODEX_PATH。");
    if (!resolution.launch) throw new Error(resolution.error);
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
    const configured = Object.entries(harness.env).find(([key]) => key.toUpperCase() === "CODEX_HOME")?.[1]?.trim();
    const home = configured || process.env.CODEX_HOME || this.options.codexHomePath;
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
