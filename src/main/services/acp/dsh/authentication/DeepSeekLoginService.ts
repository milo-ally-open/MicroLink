import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { DeepSeekLoginStartResult, DeepSeekLoginState, HarnessConfiguration, HarnessId } from "../../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../../shared/agentCapabilities.ts";
import { buildLaunchCommand } from "../../../../utils/launchCommand.ts";
import { captureStderrTail, spawnLoginProcess, terminateLoginProcess } from "../../host/protocol/common/loginProcess.ts";
import { DEEPSEEK_WEB_URL_PATTERN, accountGrantFromCredentials, deepseekWebArgs, isLoopbackWebUrl, type AccountGrantSnapshot } from "./deepseekLogin.ts";
import { resolveHarnessDshHome } from "./dshAccountHome.ts";

/** A temporary dsh web profile serving the DeepSeek sign-in page on loopback. */
interface RunningLogin {
  child: ChildProcessWithoutNullStreams;
  url: string;
  accountFingerprint: string;
  signedIn: boolean;
  updatedAt?: number;
  error?: string;
  poll: NodeJS.Timeout | null;
  timeout: NodeJS.Timeout | null;
}

export interface DeepSeekLoginOptions {
  userDataPath: string;
  appRoot: string;
  /** Working directory for a Harness that does not configure one. */
  fallbackCwd: () => string;
  environment: (harness: HarnessConfiguration) => NodeJS.ProcessEnv;
  searchDirectories: string[];
  nodeRuntimePath: string | null;
}

/** A first boot builds the web profile, which can take a while. */
const START_TIMEOUT_MS = 90_000;
const GRANT_POLL_MS = 1500;
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * dsh's ACP profile advertises no auth method: its DeepSeek sign-in is a browser
 * flow owned by the Host web UI. Booting the same Harness under the `web` profile
 * on loopback lets the user sign in with dsh's own page; the grant is written to
 * the Harness DSH_HOME that ACP sessions already use.
 */
export class DeepSeekLoginService {
  private readonly logins = new Map<HarnessId, RunningLogin>();

  constructor(private readonly options: DeepSeekLoginOptions) {}

  async start(harness: HarnessConfiguration): Promise<DeepSeekLoginStartResult> {
    if (harness.cwd && !existsSync(harness.cwd)) throw new Error(`Harness 的工作目录不存在：${harness.cwd}`);
    const args = deepseekWebArgs(harness.args);
    this.cancel(harness.id);

    const resolution = buildLaunchCommand({ ...harness, args }, {
      searchDirectories: this.options.searchDirectories,
      baseDirectory: harness.cwd || this.options.appRoot,
      nodeRuntimePath: this.options.nodeRuntimePath
    });
    if (!resolution.launch) throw new Error(resolution.error);
    const launch = resolution.launch;
    if (harness.cwd) launch.cwd = harness.cwd;

    const credentialsPath = path.join(resolveHarnessDshHome(harness, this.options.userDataPath), ".credentials.yaml");
    const initial = this.readGrant(credentialsPath);
    const child = spawnLoginProcess(launch, { cwd: this.options.fallbackCwd(), env: this.options.environment(harness) });
    const stderr = captureStderrTail(child);

    let url: string;
    try {
      url = await this.waitForUrl(child, stderr);
    } catch (error) {
      terminateLoginProcess(child);
      throw error;
    }
    if (!isLoopbackWebUrl(url)) {
      terminateLoginProcess(child);
      throw new Error("DeepSeek 登录界面返回了非本机地址，已取消。");
    }

    const entry: RunningLogin = {
      child,
      url,
      accountFingerprint: initial.fingerprint,
      signedIn: initial.signedIn,
      poll: null,
      timeout: null
    };
    // The page writes the grant itself; polling only notices that it changed.
    entry.poll = setInterval(() => {
      const snapshot = this.readGrant(credentialsPath);
      if (snapshot.signedIn && snapshot.fingerprint !== entry.accountFingerprint) {
        entry.accountFingerprint = snapshot.fingerprint;
        entry.signedIn = true;
        entry.updatedAt = Date.now();
      }
    }, GRANT_POLL_MS);
    entry.timeout = setTimeout(() => this.cancel(harness.id), LOGIN_TIMEOUT_MS);
    child.once("close", (code) => {
      if (this.logins.get(harness.id) !== entry) return;
      if (entry.poll) clearInterval(entry.poll);
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.error = `登录界面已退出${code === null ? "" : `（退出码 ${code}）`}。`;
    });
    this.logins.set(harness.id, entry);
    return { url };
  }

  state(harness: HarnessConfiguration | undefined): DeepSeekLoginState {
    const entry = harness ? this.logins.get(harness.id) : undefined;
    if (!entry) {
      // No temporary page is running: report the stored grant so the dialog can
      // say whether signing in is still needed.
      const signedIn = harness && capabilityProfileOf(harness.capabilityProfile) === "deepseek"
        ? this.readGrant(path.join(resolveHarnessDshHome(harness, this.options.userDataPath), ".credentials.yaml")).signedIn
        : false;
      return { running: false, signedIn };
    }
    return {
      running: entry.child.exitCode === null,
      signedIn: entry.signedIn,
      url: entry.url,
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
      ...(entry.error ? { error: entry.error } : {})
    };
  }

  cancel(harnessId: HarnessId): void {
    const entry = this.logins.get(harnessId);
    if (!entry) return;
    this.logins.delete(harnessId);
    if (entry.poll) clearInterval(entry.poll);
    if (entry.timeout) clearTimeout(entry.timeout);
    terminateLoginProcess(entry.child);
  }

  dispose(): void {
    for (const harnessId of [...this.logins.keys()]) this.cancel(harnessId);
  }

  /** Reads only the account record; the token itself never leaves the file. */
  private readGrant(file: string): AccountGrantSnapshot {
    try {
      return accountGrantFromCredentials(readFileSync(file, "utf8"));
    } catch {
      return { signedIn: false, fingerprint: "" };
    }
  }

  private waitForUrl(child: ChildProcessWithoutNullStreams, stderr: () => string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let buffer = "";
      let settled = false;
      const finish = (action: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.stdout.off("data", onData);
        action();
      };
      const timer = setTimeout(() => finish(() => reject(new Error(stderr() || "启动 DeepSeek 登录界面超时。"))), START_TIMEOUT_MS);
      const onData = (chunk: string) => {
        buffer = (buffer + chunk).slice(-8000);
        const match = DEEPSEEK_WEB_URL_PATTERN.exec(buffer);
        if (match) finish(() => resolve(match[1]));
      };
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", onData);
      child.once("error", (error) => finish(() => reject(error)));
      child.once("close", (code) => finish(() => reject(new Error(
        `DeepSeek 登录界面已退出${code === null ? "" : `（退出码 ${code}）`}${stderr() ? `：${stderr()}` : ""}`
      ))));
    });
  }
}
