import { existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WebContents } from "electron";
import * as nodePty from "node-pty";
import { IPC } from "../../../../../shared/ipc";
import type { TerminalSessionInfo } from "../../../../../shared/contracts/terminal";

interface TerminalProcess {
  ownerId: number;
  webContents: WebContents;
  process: nodePty.IPty;
  info: TerminalSessionInfo;
}

const MAX_SESSIONS_PER_WINDOW = 8;
const MAX_CWD_LENGTH = 4096;

function resolveWorkingDirectory(candidate?: string): string {
  if (typeof candidate === "string" && candidate.length > 0 && candidate.length <= MAX_CWD_LENGTH && path.isAbsolute(candidate)) {
    try {
      if (statSync(candidate).isDirectory()) return path.resolve(candidate);
    } catch { /* Start in the user's home when the requested workspace folder is unavailable. */ }
  }
  return os.homedir();
}

function resolveShell(): { path: string; args: string[]; name: string } {
  if (process.platform === "win32") {
    const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
    const pwsh = path.join(programFiles, "PowerShell", "7", "pwsh.exe");
    if (existsSync(pwsh)) return { path: pwsh, args: ["-NoLogo"], name: "PowerShell 7" };
    const windowsPowerShell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    if (existsSync(windowsPowerShell)) return { path: windowsPowerShell, args: ["-NoLogo"], name: "Windows PowerShell" };
    return { path: process.env.ComSpec ?? "cmd.exe", args: [], name: "Command Prompt" };
  }
  const shellPath = process.env.SHELL && path.isAbsolute(process.env.SHELL)
    ? process.env.SHELL
    : process.platform === "darwin" ? "/bin/zsh" : "/bin/bash";
  return { path: shellPath, args: [], name: path.basename(shellPath) };
}

/** Owns local PTY processes and streams their output only to their creating window. */
export class TerminalService {
  private readonly sessions = new Map<string, TerminalProcess>();

  create(webContents: WebContents, sessionId: string, requestedCwd?: string): TerminalSessionInfo {
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error("Invalid terminal session id.");
    if (this.sessions.has(sessionId)) throw new Error("This terminal session already exists.");
    const ownerCount = [...this.sessions.values()].filter((session) => session.ownerId === webContents.id).length;
    if (ownerCount >= MAX_SESSIONS_PER_WINDOW) throw new Error(`A maximum of ${MAX_SESSIONS_PER_WINDOW} terminal sessions can be open at once.`);
    if (webContents.isDestroyed()) throw new Error("The terminal window is no longer available.");

    const cwd = resolveWorkingDirectory(requestedCwd);
    const shell = resolveShell();
    const ptyProcess = nodePty.spawn(shell.path, shell.args, {
      name: "xterm-256color",
      cols: 100,
      rows: 24,
      cwd,
      env: Object.fromEntries(Object.entries(globalThis.process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    });
    const info = { id: sessionId, shellName: shell.name, cwd };
    const session: TerminalProcess = { ownerId: webContents.id, webContents, process: ptyProcess, info };
    this.sessions.set(sessionId, session);

    ptyProcess.onData((data) => {
      if (this.sessions.get(sessionId) === session && !webContents.isDestroyed()) {
        webContents.send(IPC.terminalData, { sessionId, data });
      }
    });
    ptyProcess.onExit(({ exitCode, signal }) => {
      if (this.sessions.get(sessionId) !== session) return;
      this.sessions.delete(sessionId);
      if (!webContents.isDestroyed()) webContents.send(IPC.terminalExit, { sessionId, exitCode, signal });
    });
    webContents.once("destroyed", () => this.closeOwnedBy(webContents.id));
    return info;
  }

  write(webContents: WebContents, sessionId: string, data: string): void {
    this.requireOwnedSession(webContents, sessionId).process.write(data);
  }

  resize(webContents: WebContents, sessionId: string, columns: number, rows: number): void {
    this.requireOwnedSession(webContents, sessionId).process.resize(columns, rows);
  }

  close(webContents: WebContents, sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== webContents.id) return;
    this.closeSession(sessionId, session);
  }

  dispose(): void {
    for (const [id, session] of this.sessions) this.closeSession(id, session);
  }

  private requireOwnedSession(webContents: WebContents, sessionId: string): TerminalProcess {
    const session = this.sessions.get(sessionId);
    if (!session || session.ownerId !== webContents.id) throw new Error("Terminal session not found.");
    return session;
  }

  private closeOwnedBy(ownerId: number): void {
    for (const [id, session] of this.sessions) {
      if (session.ownerId === ownerId) this.closeSession(id, session);
    }
  }

  private closeSession(id: string, session: TerminalProcess): void {
    this.sessions.delete(id);
    try { session.process.kill(); } catch { /* The process may have exited between the event and cleanup. */ }
  }
}
