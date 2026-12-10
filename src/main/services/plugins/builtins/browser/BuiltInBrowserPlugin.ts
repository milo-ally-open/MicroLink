import type { BrowserWindow } from "electron";
import { DownloadManager, registerDownloadHandlers } from "./BrowserDownloadService.ts";
import type { DownloadItem } from "../../../../../shared/contracts/downloads.ts";

/** Electron host adapter for the bundled Browser plugin's webview and downloads. */
export class BuiltInBrowserPlugin {
  private readonly downloads: DownloadManager;

  constructor(emitDownloads: (items: DownloadItem[]) => void) {
    this.downloads = new DownloadManager(emitDownloads);
  }

  register(): void {
    registerDownloadHandlers(this.downloads);
  }

  attachToWindow(window: BrowserWindow): void {
    this.downloads.attach(window.webContents.session);
    window.webContents.on("will-attach-webview", (event, webPreferences, params) => {
      delete (webPreferences as { preload?: string }).preload;
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      if (!isWebUrl(params.src)) event.preventDefault();
    });
    window.webContents.on("did-attach-webview", (_event, contents) => {
      this.downloads.attach(contents.session);
      contents.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
      contents.setWindowOpenHandler(({ url }) => {
        if (isWebUrl(url)) void contents.loadURL(url);
        return { action: "deny" };
      });
      contents.on("will-navigate", (event, url) => { if (!isWebUrl(url)) event.preventDefault(); });
      contents.on("will-redirect", (event, url) => { if (!isWebUrl(url)) event.preventDefault(); });
    });
  }

  dispose(): void {
    this.downloads.dispose();
  }
}

function isWebUrl(value: string): boolean { return /^https?:/i.test(value); }
