import { clipboard, ipcMain } from "electron";
import { IPC } from "../../shared/ipc";
import type { TerminalService } from "../services/terminal/TerminalService";

const isSessionId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
const MAX_TERMINAL_TEXT_LENGTH = 4 * 1024 * 1024;

export function registerTerminalIpcHandlers(service: TerminalService): void {
  ipcMain.handle(IPC.terminalCreate, (event, sessionId, cwd) => {
    if (!isSessionId(sessionId)) throw new Error("Invalid terminal session id.");
    if (cwd !== undefined && (typeof cwd !== "string" || cwd.length > 4096)) throw new Error("Invalid terminal working directory.");
    return service.create(event.sender, sessionId, cwd);
  });
  ipcMain.handle(IPC.terminalWrite, (event, sessionId, data) => {
    if (!isSessionId(sessionId) || typeof data !== "string" || data.length > MAX_TERMINAL_TEXT_LENGTH) throw new Error("Invalid terminal input.");
    service.write(event.sender, sessionId, data);
  });
  ipcMain.handle(IPC.terminalResize, (event, sessionId, columns, rows) => {
    if (!isSessionId(sessionId) || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || columns > 500 || rows < 2 || rows > 300) {
      throw new Error("Invalid terminal size.");
    }
    service.resize(event.sender, sessionId, columns, rows);
  });
  ipcMain.handle(IPC.terminalClose, (event, sessionId) => {
    if (!isSessionId(sessionId)) throw new Error("Invalid terminal session id.");
    service.close(event.sender, sessionId);
  });
  ipcMain.handle(IPC.terminalClipboardRead, () => clipboard.readText());
  ipcMain.handle(IPC.terminalClipboardWrite, (_event, text) => {
    if (typeof text !== "string" || text.length > MAX_TERMINAL_TEXT_LENGTH) throw new Error("Invalid terminal clipboard text.");
    clipboard.writeText(text);
  });
}
