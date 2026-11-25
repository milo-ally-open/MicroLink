import { spawnSync, type ChildProcess } from "node:child_process";

/**
 * Stop a spawned service and its descendants. POSIX callers must spawn with
 * `detached: true`, which gives the service its own process group. Windows
 * command shims instead use taskkill because cmd.exe does not create a group.
 */
export function terminateProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid || child.exitCode !== null || child.signalCode !== null) return;

  try { child.stdin?.end(); } catch { /* already closed */ }

  if (process.platform === "win32") {
    try {
      spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${pid} /T /F`], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000
      });
    } catch { /* the process may already be gone */ }
    try { child.kill(); } catch { /* already closed */ }
    return;
  }

  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try { child.kill("SIGTERM"); } catch { /* already closed */ }
    return;
  }

  const forceKill = setTimeout(() => {
    try { process.kill(-pid, "SIGKILL"); } catch { /* the process group has exited */ }
  }, 1500);
  forceKill.unref();
  child.once("close", () => clearTimeout(forceKill));
}
