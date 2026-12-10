import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import type { HarnessConfiguration, HarnessProbeErrorCode, HarnessProbeReport } from "../../../../../../shared/contracts/harness.ts";
import { buildLaunchCommand, type LaunchCommand } from "../../../../../utils/launchCommand.ts";
import { terminateProcessTree } from "../../../../../utils/terminateProcessTree.ts";
import { ACP_CLIENT_CAPABILITIES, ACP_PROTOCOL_LABEL, ACP_PROTOCOL_VERSION, readAcpCapabilities, supportsAcpProtocolVersion } from "../../../../../../shared/acpProtocol.ts";

/**
 * How long a single "test connection" may take. The probe launches the same
 * executable, with the same environment, that a real session would use, so a
 * hung Harness must be bounded rather than leaving a dialog spinning.
 */
export const HARNESS_PROBE_TIMEOUT_MS = 20_000;

const CLIENT_INFO = { name: "vibestudio", title: "VibeStudio", version: "0.2.0" };
const MAX_LISTED_OPTIONS = 20;

export interface HarnessProbeInput {
  harness: HarnessConfiguration;
  /** Resolved automatic launch; manual configs continue through normal resolution. */
  launchOverride?: LaunchCommand;
  /** Harness executable path to report when an adapter launches through a runtime. */
  reportExecutable?: string;
  /** Working directory for the ACP session; usually the primary workspace folder. */
  workspace: string;
  /** PATH entries used to resolve a bare command. */
  searchDirectories: string[];
  /** Directory relative commands are resolved against; defaults to the workspace. */
  baseDirectory?: string;
  nodeRuntimePath?: string | null;
  environment: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: Record<string, any>;
  result?: Record<string, any>;
  error?: { code?: number; message?: string };
}

interface PendingRequest {
  resolve: (value: Record<string, any>) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** A failure that already knows which user-facing category it belongs to. */
class ProbeFailure extends Error {
  readonly code: HarnessProbeErrorCode;
  readonly nextStep: string;

  constructor(code: HarnessProbeErrorCode, message: string, nextStep: string) {
    super(message);
    this.code = code;
    this.nextStep = nextStep;
  }
}

class ProbeTimeoutError extends Error {}

class ProbeExitError extends Error {
  readonly stderr: string;

  constructor(message: string, stderr: string) {
    super(message);
    this.stderr = stderr;
  }
}

function flattenOptionNames(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  const names: string[] = [];
  for (const entry of options) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, any>;
    if (Array.isArray(record.options)) {
      names.push(...flattenOptionNames(record.options));
      continue;
    }
    if (typeof record.name === "string" && record.name.trim()) names.push(record.name.trim());
  }
  return [...new Set(names)].slice(0, MAX_LISTED_OPTIONS);
}

function selectOptions(configOptions: unknown, category: string, pattern: RegExp): string[] {
  const entries = Array.isArray(configOptions) ? configOptions as Array<Record<string, any>> : [];
  const match = entries.find((entry) => entry?.type === "select" &&
    (String(entry.category ?? "") === category || pattern.test(`${entry.id ?? ""} ${entry.name ?? ""}`)));
  return flattenOptionNames(match?.options);
}

/**
 * Verifies that a Harness can actually be launched and speaks ACP: resolve the
 * command exactly like a real session, spawn it, `initialize`, then `session/new`.
 *
 * The probe is read-only: it never prompts the model, never reads or writes
 * workspace files, and answers any server-initiated permission or filesystem
 * request with a refusal. `session/new` is enough to prove the profile loads and
 * reveals the model catalog, without spending tokens.
 */
export async function probeHarnessConfiguration(input: HarnessProbeInput): Promise<HarnessProbeReport> {
  const checkedAt = Date.now();
  const timeoutMs = input.timeoutMs ?? HARNESS_PROBE_TIMEOUT_MS;

  const finish = (patch: Partial<HarnessProbeReport> & { ok: boolean }): HarnessProbeReport => ({
    checkedAt,
    durationMs: Date.now() - checkedAt,
    ...patch
  });
  const fail = (code: HarnessProbeErrorCode, message: string, nextStep: string, stderr?: string) => finish({
    ok: false,
    error: { code, message, nextStep, ...(stderr?.trim() ? { stderr: stderr.trim() } : {}) }
  });

  const harness = input.harness;
  const command = harness.command.trim();
  if (!command && !input.launchOverride) {
    return fail("invalid-config", "还没有填写启动命令。", "填写可执行文件名称，例如 codex-acp 或 dsh。");
  }
  if (harness.cwd && !existsSync(harness.cwd)) {
    return fail("invalid-config", `工作目录不存在：${harness.cwd}`, "重新选择工作目录，或留空以使用当前工作区。");
  }
  const baseDirectory = harness.cwd || input.baseDirectory || input.workspace;
  if (!existsSync(baseDirectory)) {
    return fail("invalid-config", `工作目录不存在：${baseDirectory}`, "先为当前工作区添加本地文件夹，再测试连接。");
  }

  const resolution = input.launchOverride
    ? { launch: input.launchOverride, executablePath: input.reportExecutable ?? input.launchOverride.command, error: "" }
    : buildLaunchCommand(harness, {
      searchDirectories: input.searchDirectories,
      baseDirectory,
      nodeRuntimePath: input.nodeRuntimePath ?? null
    });
  if (!resolution.launch) {
    const missing = /PATH/.test(resolution.error);
    return fail(
      missing ? "missing-command" : "invalid-config",
      resolution.error,
      missing ? `安装「${command}」，或在这里填写它的完整路径。` : "检查启动命令与参数。"
    );
  }
  const launch: LaunchCommand = resolution.launch;

  let child: ChildProcessWithoutNullStreams | null = null;
  let stderr = "";
  let buffer = "";
  let sequence = 0;
  let spawnFailure: Error | null = null;
  let closed = false;
  let timedOut = false;
  const pending = new Map<number, PendingRequest>();

  const settleAll = (error: Error) => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  };

  const send = (message: Record<string, unknown>) => {
    if (!child || closed || !child.stdin.writable) throw new ProbeExitError("服务进程已经关闭。", stderr);
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };

  const respond = (id: string | number, result: Record<string, unknown>) => {
    try { send({ jsonrpc: "2.0", id, result }); } catch { /* the process may be gone */ }
  };

  const respondError = (id: string | number, message: string) => {
    try { send({ jsonrpc: "2.0", id, error: { code: -32000, message } }); } catch { /* the process may be gone */ }
  };

  const handleMessage = (message: JsonRpcMessage) => {
    if (message.method && message.id !== undefined) {
      // Server-initiated request. The probe has no workspace services, so it
      // refuses politely instead of hanging or touching the user's files.
      if (message.method === "session/request_permission") respond(message.id, { outcome: { outcome: "cancelled" } });
      else if (message.method === "elicitation/create") respond(message.id, { action: "decline" });
      else if (message.method === "fs/read_text_file" || message.method === "fs/write_text_file") {
        respondError(message.id, "VibeStudio 的连通测试不会读写文件。");
      } else respondError(message.id, `连通测试不支持 ${message.method}。`);
      return;
    }
    if (typeof message.id !== "number") return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message || "服务返回了错误。"));
    else request.resolve(message.result || {});
  };

  const request = (method: string, params: Record<string, unknown>): Promise<Record<string, any>> => {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new ProbeTimeoutError(`等待 ${method} 响应超时。`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        send({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  const deadline = setTimeout(() => {
    if (!pending.size) return;
    timedOut = true;
    settleAll(new ProbeTimeoutError("超时"));
  }, timeoutMs);

  /** Stop the service process and any descendants it launched. */
  const terminate = () => {
    if (!child) return;
    terminateProcessTree(child);
  };

  let phase: "launch" | "initialize" | "session" = "launch";
  try {
    phase = "launch";
    child = spawn(launch.command, launch.args, {
      cwd: harness.cwd || baseDirectory,
      env: { ...input.environment, ...launch.env },
      windowsHide: true,
      windowsVerbatimArguments: launch.windowsVerbatimArguments,
      shell: false,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"]
    });

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        try { handleMessage(JSON.parse(line) as JsonRpcMessage); } catch { /* ignore malformed lines */ }
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-4000); });
    child.once("error", (error: Error) => {
      spawnFailure = error;
      settleAll(error);
    });
    child.once("close", (code, signal) => {
      closed = true;
      const detail = "服务进程已退出" +
        (code === null ? "" : `（退出码 ${code}）`) +
        (signal ? `（${signal}）` : "");
      settleAll(new ProbeExitError(stderr.trim() ? `${detail}：${stderr.trim()}` : detail, stderr));
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ProbeTimeoutError("启动进程超时。")), Math.min(timeoutMs, 10_000));
      const cleanup = () => {
        clearTimeout(timer);
        child?.removeListener("spawn", onSpawn);
        child?.removeListener("error", onError);
      };
      const onSpawn = () => { cleanup(); resolve(); };
      const onError = (error: Error) => { cleanup(); reject(error); };
      child!.once("spawn", onSpawn);
      child!.once("error", onError);
    });

    phase = "initialize";
    const initialized = await request("initialize", {
      protocolVersion: ACP_PROTOCOL_VERSION,
      clientInfo: CLIENT_INFO,
      clientCapabilities: ACP_CLIENT_CAPABILITIES
    });
    if (!supportsAcpProtocolVersion(initialized.protocolVersion)) {
      throw new ProbeFailure(
        "protocol-mismatch",
        `该服务使用 ACP 版本 ${String(initialized.protocolVersion)}，VibeStudio 目前只支持 ${ACP_PROTOCOL_LABEL}。`,
        "升级或降级这个 ACP 服务，使它支持 ACP v1。"
      );
    }
    const info = initialized.agentInfo && typeof initialized.agentInfo === "object" ? initialized.agentInfo as Record<string, any> : {};
    const agentName = typeof info.title === "string" && info.title.trim()
      ? info.title.trim()
      : typeof info.name === "string" && info.name.trim() ? info.name.trim() : "";
    const agentVersion = typeof info.version === "string" ? info.version.trim() : "";

    phase = "session";
    const created = await request("session/new", {
      cwd: baseDirectory,
      mcpServers: []
    });
    if (typeof created.sessionId !== "string" || !created.sessionId) {
      throw new ProbeFailure("session-failed", "服务已连接，但没有返回 sessionId。", "检查该服务的版本，或查看它自己的日志。");
    }

    return finish({
      ok: true,
      executable: resolution.executablePath ?? launch.command,
      ...(agentName ? { agentName } : {}),
      ...(agentVersion ? { agentVersion } : {}),
      protocolVersion: initialized.protocolVersion,
      models: selectOptions(created.configOptions, "model", /model|模型/i),
      reasoningEfforts: selectOptions(created.configOptions, "thought_level", /reasoning|thought|推理/i),
      capabilities: readAcpCapabilities(initialized.agentCapabilities)
    });
  } catch (error) {
    if (timedOut) {
      return fail("timeout", `服务在 ${Math.round(timeoutMs / 1000)} 秒内没有完成启动和握手。`, "检查是否被杀毒软件拦截，或该服务是否需要先登录。", stderr);
    }
    if (error instanceof ProbeFailure) return fail(error.code, error.message, error.nextStep, stderr);
    if (error instanceof ProbeTimeoutError) {
      return fail("timeout", `服务在 ${Math.round(timeoutMs / 1000)} 秒内没有响应：${error.message}`, "检查该服务是否卡在登录或初始化。", stderr);
    }
    const errno = error as NodeJS.ErrnoException;
    if (spawnFailure || errno?.code) {
      if (errno.code === "ENOENT") {
        return fail("missing-command", `无法启动「${command}」：系统找不到这个文件。`, "确认已安装，或填写完整路径。");
      }
      if (errno.code === "EACCES" || errno.code === "EPERM") {
        return fail("not-executable", `没有权限执行「${command}」。`, "检查文件权限，或改用有执行权限的安装位置。");
      }
      return fail("launch-failed", `无法启动「${command}」：${errno.message ?? String(error)}`, "检查命令、参数和工作目录。");
    }
    if (error instanceof ProbeExitError) {
      return fail(
        "process-exited",
        error.message,
        "复制上面的错误去搜索，或确认该服务的版本和依赖是否完整。",
        error.stderr
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    if (phase === "session") return fail("session-failed", `已连接，但无法创建会话：${message}`, "检查该服务的账户、配置和版本。", stderr);
    if (phase === "initialize") return fail("initialize-failed", `服务返回错误：${message}`, "查看该服务自己的日志。", stderr);
    return fail("launch-failed", message, "检查命令、参数和工作目录。", stderr);
  } finally {
    clearTimeout(deadline);
    terminate();
  }
}
