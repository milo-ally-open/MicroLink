import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { LaunchCommand } from "../../../../../utils/launchCommand.ts";
import { terminateProcessTree } from "../../../../../utils/terminateProcessTree.ts";

/** Spawns a Harness CLI whose stdout announces the sign-in instructions. */
export function spawnLoginProcess(launch: LaunchCommand, options: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcessWithoutNullStreams {
  return spawn(launch.command, launch.args, {
    cwd: launch.cwd || options.cwd,
    env: { ...options.env, ...launch.env },
    windowsHide: true,
    windowsVerbatimArguments: launch.windowsVerbatimArguments,
    shell: false,
    detached: process.platform !== "win32",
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
 * Ends a sign-in CLI and its children on Windows and POSIX systems.
 */
export function terminateLoginProcess(child: ChildProcessWithoutNullStreams): void {
  terminateProcessTree(child);
}
