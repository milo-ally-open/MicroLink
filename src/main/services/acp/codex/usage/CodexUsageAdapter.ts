import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { HarnessConfiguration, HarnessUsageSnapshot, HarnessUsageWindow } from "../../../../../shared/contracts/harness";
import type { NodeRuntime } from "../../../../utils/nodeRuntime";
import { terminateProcessTree } from "../../../../utils/terminateProcessTree";
import { buildLaunchCommand, type LaunchCommand } from "../../../../utils/launchCommand";

type JsonRpcResponse = { id?: number; result?: unknown; error?: { message?: string } };

export class CodexUsageAdapter {
  constructor(
    private readonly runtime: NodeRuntime | null,
    private readonly codexHomePath: string,
    private readonly tempPath: string,
    private readonly appRoot: string,
    private readonly searchDirectories: () => string[],
    private readonly environmentFor: (harness: HarnessConfiguration) => NodeJS.ProcessEnv
  ) {}

  async read(harness: HarnessConfiguration): Promise<HarnessUsageSnapshot> {
    const checkedAt = Date.now();
    const environment = this.environmentFor(harness);
    const configuredCommand = environment.CODEX_PATH?.trim() || "codex";
    const javascriptEntry = /\.(?:c|m)?js$/i.test(configuredCommand);
    const command = javascriptEntry ? "node" : configuredCommand;
    const args = javascriptEntry ? [configuredCommand, "app-server"] : ["app-server"];
    const resolution = buildLaunchCommand({ ...harness, command, args }, {
      searchDirectories: this.searchDirectories(),
      baseDirectory: harness.cwd || this.appRoot,
      nodeRuntimePath: this.runtime?.path ?? null
    });
    if (!resolution.launch) return { harnessId: "codex", status: "error", checkedAt };
    const launch: LaunchCommand = resolution.launch;

    let child: ChildProcessWithoutNullStreams | null = null;
    let requestId = 0;
    const pending = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void; timer: NodeJS.Timeout }>();
    const cleanupPending = (error: Error) => {
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(error);
      }
      pending.clear();
    };

    try {
      child = spawn(launch.command, launch.args, {
        cwd: launch.cwd || harness.cwd || this.appRoot,
        env: {
          ...environment,
          ...launch.env,
          CODEX_HOME: environment.CODEX_HOME || this.codexHomePath,
          TEMP: environment.TEMP || this.tempPath,
          TMP: environment.TMP || this.tempPath,
          TMPDIR: environment.TMPDIR || this.tempPath
        },
        stdio: ["pipe", "pipe", "pipe"],
        detached: process.platform !== "win32",
        windowsHide: true,
        windowsVerbatimArguments: launch.windowsVerbatimArguments
      });

      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        let response: JsonRpcResponse;
        try { response = JSON.parse(line) as JsonRpcResponse; } catch { return; }
        if (typeof response.id !== "number") return;
        const request = pending.get(response.id);
        if (!request) return;
        pending.delete(response.id);
        clearTimeout(request.timer);
        if (response.error) request.reject(new Error(response.error.message || "Codex account request failed"));
        else request.resolve(response.result);
      });

      const processError = (error: Error) => cleanupPending(error);
      child.on("error", processError);
      child.on("exit", (code, signal) => cleanupPending(new Error(`Codex App Server exited (${code ?? signal ?? "unknown"})`)));

      const notify = (method: string, params?: Record<string, unknown>) => {
        if (!child || child.stdin.destroyed) throw new Error("Codex App Server is not available");
        child.stdin.write(`${JSON.stringify({ method, ...(params ? { params } : {}) })}\n`);
      };

      const request = (method: string, params?: Record<string, unknown>) => new Promise<unknown>((resolve, reject) => {
        if (!child || child.stdin.destroyed) { reject(new Error("Codex App Server is not available")); return; }
        const id = ++requestId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Codex App Server request timed out"));
        }, 8_000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(`${JSON.stringify({ method, id, ...(params ? { params } : {}) })}\n`, (error) => {
          if (!error) return;
          const pendingRequest = pending.get(id);
          if (!pendingRequest) return;
          pending.delete(id);
          clearTimeout(pendingRequest.timer);
          reject(error);
        });
      });

      await request("initialize", {
        clientInfo: { name: "vibestudio", title: "VibeStudio", version: "1.0.0" },
        capabilities: { experimentalApi: false }
      });
      notify("initialized");
      const account = await request("account/read", { refreshToken: false }) as {
        account?: { type?: string } | null;
        requiresOpenaiAuth?: boolean;
      };
      if (!account?.account || !["chatgpt", "chatgptAuthTokens"].includes(account.account.type || "")) {
        return { harnessId: "codex", status: account?.requiresOpenaiAuth ? "needsLogin" : "notSupported", checkedAt: Date.now() };
      }

      const result = await request("account/rateLimits/read") as Record<string, unknown>;
      const windows = parseRateLimitWindows(result);
      return {
        harnessId: "codex",
        status: windows.length ? "ready" : "noWindows",
        checkedAt: Date.now(),
        windows
      };
    } catch {
      return { harnessId: "codex", status: "error", checkedAt: Date.now() };
    } finally {
      if (child) {
        terminateProcessTree(child);
      }
      for (const request of pending.values()) clearTimeout(request.timer);
      pending.clear();
    }
  }
}

function parseRateLimitWindows(result: Record<string, unknown>): HarnessUsageWindow[] {
  const byLimitId = result.rateLimitsByLimitId;
  const limits: unknown[] = [];
  if (byLimitId && typeof byLimitId === "object" && !Array.isArray(byLimitId)) {
    const entries = Object.entries(byLimitId as Record<string, unknown>);
    const preferred = entries.find(([key]) => key.toLowerCase() === "codex");
    if (preferred) limits.push(preferred[1]);
    limits.push(...entries.filter(([key]) => key.toLowerCase() !== "codex").map(([, value]) => value));
  }
  if (result.rateLimits) limits.push(result.rateLimits);

  const windows = new Map<number, HarnessUsageWindow>();
  for (const limit of limits) {
    if (!limit || typeof limit !== "object" || Array.isArray(limit)) continue;
    for (const key of ["primary", "secondary"]) {
      const window = (limit as Record<string, unknown>)[key];
      if (!window || typeof window !== "object" || Array.isArray(window)) continue;
      const value = window as Record<string, unknown>;
      const duration = value.windowDurationMins;
      const usedPercent = value.usedPercent;
      if ((duration !== 300 && duration !== 10080) || typeof usedPercent !== "number" || !Number.isFinite(usedPercent)) continue;
      if (windows.has(duration)) continue;
      windows.set(duration, {
        windowDurationMinutes: duration,
        usedPercent: Math.max(0, Math.min(100, usedPercent)),
        resetsAt: typeof value.resetsAt === "number" && Number.isFinite(value.resetsAt) ? value.resetsAt : null
      });
    }
  }
  return [...windows.values()].sort((left, right) => left.windowDurationMinutes - right.windowDurationMinutes);
}
