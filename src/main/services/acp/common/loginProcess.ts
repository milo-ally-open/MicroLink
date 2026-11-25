import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { LaunchCommand } from "../../../utils/launchCommand";

/** Spawns a Harness CLI whose stdout announces the sign-in instructions. */
export function spawnLoginProcess(launch: LaunchCommand, options: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcessWithoutNullStreams {
  return spawn(launch.command, launch.args, {
    cwd: launch.cwd || options.cwd,
    env: options.env,
    windowsHide: true,
    windowsVerbatimArguments: launch.windowsVerbatimArguments,
    shell: false,
    stdio: ["pipe", "pipe", "pipe"]
  });
}

/** Keeps the tail of a CLI's stderr, so a failed sign-in can explain itself. */
export function captureStderrTail(child: ChildProcessWithoutNullStreams, limit = 4000): () => string {
  let text = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => { text = (text + chunk).slice(-limit); });
  return () => text.trim();
}

/**
 * Ends a sign-in CLI and its children. On Windows a `.cmd` shim runs through
 * `cmd.exe`, so only the process tree can be trusted to be gone.
 */
export function terminateLoginProcess(child: ChildProcessWithoutNullStreams): void {
  const pid = child.pid;
  if (process.platform === "win32" && pid) {
    try {
      spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${pid} /T /F`], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000
      });
    } catch { /* the process may already be gone */ }
  }
  try { child.stdin.end(); } catch { /* already closed */ }
  try { child.kill(); } catch { /* already closed */ }
}
