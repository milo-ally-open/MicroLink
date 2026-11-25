import { app, ipcMain, shell, type Session } from "electron";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, writeFileSync, type WriteStream } from "node:fs";
import path from "node:path";
import type { DownloadItem } from "../../shared/types";
import { IPC } from "../../shared/ipc";
import { requireText } from "./validate";

/** How often the renderer hears about an active transfer. */
const PROGRESS_INTERVAL_MS = 150;
const MAX_ENTRIES = 100;

interface Transfer extends DownloadItem {
  controller: AbortController;
}

/**
 * The in-app browser's downloads. Chromium's own writer cannot open a file under
 * MicroLink's restricted token, and Electron has no download shelf, so the in-app
 * browser takes the transfer over: fetch it with the webview session (cookies
 * included), stream it to disk, and report progress to the download panel.
 */
export class DownloadManager {
  private readonly transfers = new Map<string, Transfer>();
  private readonly attached = new WeakSet<Session>();

  constructor(private readonly emit: (items: DownloadItem[]) => void) {}

  attach(session: Session): void {
    if (this.attached.has(session)) return;
    this.attached.add(session);
    session.on("will-download", (_event, item) => {
      const request = { url: item.getURL(), name: item.getFilename(), totalBytes: item.getTotalBytes() };
      // Hand the transfer to the main process instead of the broken native path.
      item.cancel();
      void this.start(session, request);
    });
  }

  list(): DownloadItem[] {
    return [...this.transfers.values()]
      .sort((left, right) => right.startedAt - left.startedAt)
      .map((transfer) => {
        const { controller: _controller, ...item } = transfer;
        return item;
      });
  }

  cancel(id: string): void {
    const transfer = this.transfers.get(id);
    if (!transfer || transfer.state !== "progressing") return;
    transfer.state = "cancelled";
    transfer.controller.abort();
    this.publish();
  }

  /**
   * Asks the already-running Explorer to reveal the file. This goes through the
   * shell's folder-and-select call, so MicroLink never starts an Explorer process
   * itself; that is what a normal browser does and what avoids the permission
   * error a Low-integrity process gets when it tries to start one.
   */
  showInFolder(id: string): string | null {
    const transfer = this.transfers.get(id);
    if (!transfer?.path) return null;
    if (!existsSync(transfer.path)) {
      this.markMissing(transfer);
      return null;
    }
    const target = transfer.path;
    // Explorer only accepts /select,<path> as a single argument. A normal
    // (medium-integrity) app gets the folder opened and the file selected here.
    try {
      const child = spawn("explorer.exe", ["/select," + target], { detached: true, stdio: "ignore", windowsHide: true });
      child.once("error", () => shell.showItemInFolder(target));
      child.unref();
    } catch {
      shell.showItemInFolder(target);
    }
    return target;
  }

  clear(): void {
    for (const [id, transfer] of this.transfers) {
      if (transfer.state !== "progressing") this.transfers.delete(id);
    }
    this.publish();
  }

  private async start(session: Session, request: { url: string; name: string; totalBytes: number }): Promise<void> {
    const directory = destinationDirectory();
    const name = safeFileName(request.name || fileNameFromUrl(request.url));
    const target = availablePath(path.join(directory, name));
    const transfer: Transfer = {
      id: randomUUID(),
      name,
      url: request.url,
      path: target,
      folder: path.basename(directory),
      fallback: path.resolve(directory) !== path.resolve(app.getPath("downloads")),
      receivedBytes: 0,
      totalBytes: Math.max(0, request.totalBytes),
      state: "progressing",
      startedAt: Date.now(),
      updatedAt: Date.now(),
      speedBytesPerSecond: 0,
      controller: new AbortController()
    };
    this.transfers.set(transfer.id, transfer);
    this.trim();
    this.publish();

    const temporary = `${target}.crdownload`;
    let file: WriteStream | null = null;
    try {
      mkdirSync(directory, { recursive: true });
      const response = await session.fetch(transfer.url, { signal: transfer.controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const length = Number(response.headers.get("content-length") ?? 0);
      if (Number.isFinite(length) && length > 0) transfer.totalBytes = length;
      if (!response.body) throw new Error("The server returned no content.");

      file = createWriteStream(temporary);
      const reader = response.body.getReader();
      let lastTime = Date.now();
      let lastBytes = 0;
      let lastPublish = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (transfer.state !== "progressing") throw new Error("cancelled");
        await writeChunk(file, value);
        transfer.receivedBytes += value.byteLength;
        const now = Date.now();
        if (now - lastPublish < PROGRESS_INTERVAL_MS) continue;
        const seconds = (now - lastTime) / 1000;
        if (seconds > 0) transfer.speedBytesPerSecond = Math.round((transfer.receivedBytes - lastBytes) / seconds);
        lastTime = now;
        lastBytes = transfer.receivedBytes;
        lastPublish = now;
        transfer.updatedAt = now;
        this.publish();
      }
      await closeStream(file);
      file = null;

      renameSync(temporary, target);
      transfer.state = "completed";
      transfer.receivedBytes = transfer.totalBytes || transfer.receivedBytes;
      transfer.speedBytesPerSecond = 0;
      transfer.updatedAt = Date.now();
      this.publish();
    } catch (error) {
      if (file) await closeStream(file).catch(() => undefined);
      rmSync(temporary, { force: true });
      if (transfer.state === "cancelled") {
        transfer.speedBytesPerSecond = 0;
        transfer.updatedAt = Date.now();
        this.publish();
        return;
      }
      transfer.state = "failed";
      transfer.error = error instanceof Error ? error.message : String(error);
      transfer.speedBytesPerSecond = 0;
      transfer.updatedAt = Date.now();
      this.publish();
    }
  }

  private markMissing(transfer: Transfer): void {
    transfer.state = "failed";
    transfer.error = "文件已被移动或删除";
    transfer.updatedAt = Date.now();
    this.publish();
  }

  private fail(transfer: Transfer, error: string): void {
    transfer.state = "failed";
    transfer.error = error;
    transfer.updatedAt = Date.now();
    this.publish();
  }

  private trim(): void {
    while (this.transfers.size > MAX_ENTRIES) {
      const oldest = [...this.transfers.values()]
        .filter((transfer) => transfer.state !== "progressing")
        .sort((left, right) => left.startedAt - right.startedAt)[0];
      if (!oldest) break;
      this.transfers.delete(oldest.id);
    }
  }

  private publish(): void {
    this.emit(this.list());
  }
}

export function registerDownloadHandlers(manager: DownloadManager): void {
  ipcMain.handle(IPC.downloadsList, () => manager.list());
  ipcMain.handle(IPC.downloadsCancel, (_event, id) => manager.cancel(requireText(id, "无效的下载 ID。")));
  ipcMain.handle(IPC.downloadsShow, (_event, id) => manager.showInFolder(requireText(id, "无效的下载 ID。")));
  ipcMain.handle(IPC.downloadsClear, () => manager.clear());
}

function writeChunk(stream: WriteStream, chunk: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write(chunk, (error) => (error ? reject(error) : resolve()));
  });
}

function closeStream(stream: WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (stream.closed) { resolve(); return; }
    stream.end(() => resolve());
  });
}

/** Windows forbids these characters in a file name. */
function safeFileName(value: string): string {
  const name = path.basename(value || "download").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  return name.slice(0, 180) || "download";
}

function fileNameFromUrl(value: string): string {
  try {
    return decodeURIComponent(path.basename(new URL(value).pathname)) || "download";
  } catch {
    return "download";
  }
}

/** Chrome-like `file (2).ext` so a second download never overwrites the first. */
function availablePath(target: string): string {
  if (!existsSync(target)) return target;
  const extension = path.extname(target);
  const stem = target.slice(0, target.length - extension.length);
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${stem} (${index})${extension}`;
    if (!existsSync(candidate)) return candidate;
  }
  return target;
}

/** Writing a probe file is the only reliable check: ACLs and integrity levels differ. */
function canWrite(directory: string): boolean {
  const probe = path.join(directory, `.microlink-write-probe-${process.pid}`);
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(probe, "");
    rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * A real browser saves into Downloads. Respect that first; when the profile
 * denies write access there (redirected or ACL-protected folders), keep a
 * visible fallback instead of failing the download.
 */
function destinationDirectory(): string {
  const candidates = [
    app.getPath("downloads"),
    path.join(app.getPath("documents"), "MicroLink Downloads"),
    path.join(app.getPath("userData"), "downloads"),
    app.getPath("temp")
  ];
  for (const candidate of candidates) {
    if (canWrite(candidate)) return candidate;
  }
  return app.getPath("temp");
}
