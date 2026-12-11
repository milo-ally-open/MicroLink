import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, protocol, safeStorage, shell, Tray } from "electron";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { createReadStream } from "node:fs";
import { copyFile, cp, lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { AcpManager, HarnessAdapterRegistry } from "./services/acp/AcpHost";
import { registerIpcHandlers } from "./ipc/registerHandlers";
import { registerWorkspaceTodoIpcHandlers } from "./ipc/workspaceTodoHandlers";
import { registerRemoteWorkspaceIpcHandlers } from "./ipc/remoteWorkspaceHandlers";
import { sanitizeEventForRenderer } from "./ipc/sanitizeEvent";
import { diagnosticError } from "./utils/diagnosticLog";
import { IPC } from "../shared/ipc";
import type { CoreEvent } from "../shared/contracts/events";
import { SqliteDatabase } from "./infrastructure/SqliteDatabase";
import { ApplicationEventBus } from "../core/application/events/ApplicationEventBus";
import { CoreService } from "../core/CoreService";
import { WorkspaceTodoApplicationService } from "../core/application/workspace/WorkspaceTodoApplicationService";
import { WorkspaceFileApplicationService } from "../core/application/workspace/WorkspaceFileApplicationService";
import { AgentCollaborationApplicationService } from "../core/application/communication/AgentCollaborationApplicationService";
import { ConversationApplicationService } from "../core/application/communication/ConversationApplicationService";
import { ApplicationDataApplicationService } from "../core/application/state/ApplicationDataApplicationService";
import { AgentSettingsApplicationService } from "../core/application/agent/AgentSettingsApplicationService";
import { SqliteWorkspaceTodoRepository } from "./infrastructure/SqliteWorkspaceTodoRepository";
import { SqliteApplicationStateRepository } from "./infrastructure/SqliteApplicationStateRepository";
import { prepareUserDataDirectory } from "./infrastructure/userDataMigration";
import { SqliteRemoteConnectionRepository } from "./infrastructure/SqliteRemoteConnectionRepository";
import { RemoteWorkspaceService } from "./infrastructure/RemoteWorkspaceService";
import { JsonlMcpAuditLog } from "./infrastructure/JsonlMcpAuditLog";
import { findNodeRuntime } from "./utils/nodeRuntime";
import { McpApplicationApiService } from "./services/mcp/runtime/McpApplicationApiService";
import { McpHostProcessService } from "./services/mcp/runtime/McpHostProcessService";
import { UserQuestionApplicationService } from "../core/application/communication/UserQuestionApplicationService";
import { PermissionApplicationService } from "../core/application/permissions/PermissionApplicationService";
import { McpToolApplicationService } from "../core/application/mcp/McpToolApplicationService";
import type { RemoteControlToolPort } from "../core/application/ports/RemoteControlToolPort";
import { FileWorkbenchService } from "./services/workspace/FileWorkbenchService";
import { CompositeWorkspaceFileAccess } from "./infrastructure/CompositeWorkspaceFileAccess";
import { HarnessInstallationApplicationService } from "../core/application/harness/HarnessInstallationApplicationService";
import { registerCodexHarness } from "./services/acp/codex";
import { registerDshHarness } from "./services/acp/dsh";
import { resolveApplicationWorkingDirectory } from "./infrastructure/applicationWorkingDirectory";
import { BuiltInTerminalPlugin } from "./services/plugins/builtins/terminal/BuiltInTerminalPlugin";
import { BuiltInBrowserPlugin } from "./services/plugins/builtins/browser/BuiltInBrowserPlugin";
import { ElectronDesktopRuntime } from "./desktop/ElectronDesktopRuntime";
import { resolveCodexHome } from "./services/acp/codex";
import { DesktopNotificationService, type NotificationCategory, type NotificationSound } from "./services/desktopNotifications";
import { PluginCatalogService } from "./services/plugins/PluginCatalogService";
import { resolvePluginRelativePath } from "./services/plugins/pluginManifest";
import { PluginRuntimeService } from "./services/plugins/PluginRuntimeService";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
app.setName("Vibe Studio");
let mainWindow: BrowserWindow | null = null;
let manager: AcpManager | null = null;
let core: CoreService | null = null;
let pluginCatalog: PluginCatalogService | null = null;
let desktopRuntime: ElectronDesktopRuntime | null = null;
let browserPlugin: BuiltInBrowserPlugin | null = null;
const terminalPlugin = new BuiltInTerminalPlugin();
let workspaceFiles: WorkspaceFileApplicationService | null = null;
let stateRepository: SqliteApplicationStateRepository | null = null;
let remoteWorkspaceService: RemoteWorkspaceService | null = null;
let shutdownStarted = false;
let shutdownCompleted = false;
let isQuitting = false;
let tray: Tray | null = null;
let desktopNotifications: DesktopNotificationService | null = null;
const pendingApprovals = new Map<string, string>();
const pendingQuestions = new Map<string, string>();
const generatedImageThumbnailCache = new Map<string, Buffer>();
let generatedImageThumbnailCacheBytes = 0;
const MAX_IMAGE_THUMBNAIL_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_IMAGE_THUMBNAIL_CACHE_ENTRIES = 64;
let packagedUserDataReady: Promise<void> = Promise.resolve();
// Isolated package smoke tests use a disposable user-data directory and must
// coexist with the user's already-running installed Vibe Studio instance.
const hasSingleInstanceLock = process.env.VIBESTUDIO_PACKAGE_SMOKE_TEST === "1"
  ? true
  : app.requestSingleInstanceLock();
let showWindowAfterStartup = false;

app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) showMainWindow();
  else showWindowAfterStartup = true;
});

function cacheImageThumbnail(key: string, data: Buffer): void {
  if (data.byteLength > 8 * 1024 * 1024) return;
  const previous = generatedImageThumbnailCache.get(key);
  if (previous) {
    generatedImageThumbnailCacheBytes -= previous.byteLength;
    generatedImageThumbnailCache.delete(key);
  }
  while (generatedImageThumbnailCache.size >= MAX_IMAGE_THUMBNAIL_CACHE_ENTRIES || generatedImageThumbnailCacheBytes + data.byteLength > MAX_IMAGE_THUMBNAIL_CACHE_BYTES) {
    const oldest = generatedImageThumbnailCache.keys().next().value;
    if (!oldest) break;
    const evicted = generatedImageThumbnailCache.get(oldest);
    if (evicted) generatedImageThumbnailCacheBytes -= evicted.byteLength;
    generatedImageThumbnailCache.delete(oldest);
  }
  generatedImageThumbnailCache.set(key, data);
  generatedImageThumbnailCacheBytes += data.byteLength;
}

protocol.registerSchemesAsPrivileged([{
  scheme: "vibestudio-image",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}, {
  scheme: "vibestudio-file",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}, {
  scheme: "vibestudio-plugin",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}, {
  scheme: "microlink-plugin",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

if (!app.isPackaged) {
  const defaultDevelopmentUserData = path.join(app.getAppPath(), ".dev-vibestudio-data");
  const developmentUserData = process.env.VIBESTUDIO_DEV_USER_DATA?.trim() || defaultDevelopmentUserData;
  const legacyDevelopmentData = path.join(app.getAppPath(), ".dev-microlink-data");
  if (path.resolve(developmentUserData) === path.resolve(defaultDevelopmentUserData) &&
      !existsSync(path.join(developmentUserData, "vibestudio.sqlite3")) && existsSync(legacyDevelopmentData)) {
    cpSync(legacyDevelopmentData, developmentUserData, { recursive: true, force: false });
  }
  mkdirSync(developmentUserData, { recursive: true });
  app.setPath("userData", developmentUserData);
} else if (process.env.VIBESTUDIO_PACKAGE_SMOKE_TEST === "1" && process.env.VIBESTUDIO_PACKAGE_SMOKE_DATA?.trim()) {
  // Isolate package boot validation from the current user's real data and skip
  // legacy-data migration/removal during automated install smoke tests.
  const smokeDataPath = path.resolve(process.env.VIBESTUDIO_PACKAGE_SMOKE_DATA);
  packagedUserDataReady = Promise.resolve();
  app.setPath("userData", smokeDataPath);
  app.setPath("sessionData", path.join(smokeDataPath, "Session Data"));
  app.setPath("crashDumps", path.join(smokeDataPath, "Crashpad"));
} else {
  const appDataPath = app.getPath("appData");
  const installRoot = path.dirname(app.getPath("exe"));
  const userDataPath = path.join(appDataPath, "VibeStudio");
  const legacyUserDataPaths = [
    path.join(installRoot, "data"),
    path.join(appDataPath, "Vibe Studio"),
    path.join(appDataPath, "MicroLink"),
    path.join(appDataPath, "同频开发版"),
    path.join(appDataPath, "同频"),
    path.join(appDataPath, "tongpin-electron")
  ].filter((candidate) => path.resolve(candidate) !== path.resolve(userDataPath));
  packagedUserDataReady = prepareUserDataDirectory(userDataPath, legacyUserDataPaths).then((source) => {
    if (source) console.info(`Migrated Vibe Studio data from ${source} to the stable user profile at ${userDataPath}; the original copy was preserved.`);
  });
  app.setPath("userData", userDataPath);
  app.setPath("sessionData", userDataPath);
  app.setPath("crashDumps", path.join(userDataPath, "Crashpad"));
}

/**
 * The shell renders dark mode by inverting its light design, which a native
 * window frame cannot follow. Mirror the shell theme into the native theme so
 * Windows paints the title bar and its caption buttons in the same shade.
 */
function applyWindowTheme(theme: "light" | "dark"): void {
  nativeTheme.themeSource = theme;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(theme === "dark" ? "#0b0b0a" : "#f7f7f5");
  }
}

function showMainWindow(roomId?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.focus();
  if (roomId) {
    mainWindow.webContents.send(IPC.notificationOpen, roomId);
  }
}

function flushRendererApplicationData(): Promise<void> {
  const window = mainWindow;
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return Promise.resolve();
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    let timeout: NodeJS.Timeout;
    const finish = () => {
      clearTimeout(timeout);
      ipcMain.removeListener(IPC.appDataFlushComplete, onComplete);
      resolve();
    };
    const onComplete = (event: Electron.IpcMainEvent, completedRequestId: unknown) => {
      if (event.sender.id !== window.webContents.id || completedRequestId !== requestId) return;
      finish();
    };
    ipcMain.on(IPC.appDataFlushComplete, onComplete);
    timeout = setTimeout(finish, 5000);
    window.webContents.send(IPC.appDataFlushRequest, requestId);
  });
}

function updatePendingCounts(event?: CoreEvent): void {
  if (event?.type === "permission_request") pendingApprovals.set(event.approvalId, event.roomId);
  if (event?.type === "permission_result") pendingApprovals.delete(event.approvalId);
  if (event?.type === "question_request") pendingQuestions.set(event.questionId, event.roomId);
  if (event?.type === "question_result") pendingQuestions.delete(event.questionId);
  if (tray && !tray.isDestroyed()) tray.setContextMenu(buildTrayMenu());
}

function buildTrayMenu(): Electron.Menu {
  const language = stateRepository?.loadAppData()?.language ?? "zh-CN";
  const copy = language === "en"
    ? { open: "Open Vibe Studio", approvals: (count: number) => `Pending approvals (${count})`, questions: (count: number) => `Waiting for answers (${count})`, background: "Keep running in background", quit: "Quit Vibe Studio" }
    : language === "ja"
      ? { open: "Vibe Studio を開く", approvals: (count: number) => `承認待ち（${count}）`, questions: (count: number) => `回答待ち（${count}）`, background: "バックグラウンドで実行", quit: "Vibe Studio を終了" }
      : { open: "打开 Vibe Studio", approvals: (count: number) => `待处理审批（${count}）`, questions: (count: number) => `等待回答（${count}）`, background: "退出到后台运行", quit: "彻底退出 Vibe Studio" };
  return Menu.buildFromTemplate([
    { label: copy.open, click: () => showMainWindow() },
    { type: "separator" },
    { label: copy.approvals(pendingApprovals.size), enabled: pendingApprovals.size > 0, click: () => showMainWindow(pendingApprovals.values().next().value) },
    { label: copy.questions(pendingQuestions.size), enabled: pendingQuestions.size > 0, click: () => showMainWindow(pendingQuestions.values().next().value) },
    { type: "separator" },
    { label: copy.background, click: () => mainWindow?.hide() },
    { label: copy.quit, click: () => { isQuitting = true; app.quit(); } }
  ]);
}

async function chooseCustomNotificationSound(): Promise<ReturnType<DesktopNotificationService["getPreferences"]> | null> {
  const result = await dialog.showOpenDialog({
    title: "选择通知提示音",
    properties: ["openFile"],
    filters: [{ name: "音频文件", extensions: ["wav", "mp3", "ogg", "m4a"] }]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const source = result.filePaths[0];
  const info = await stat(source);
  if (!info.isFile() || info.size > 10 * 1024 * 1024) {
    dialog.showErrorBox("无法使用此音频", "请选择小于 10 MB 的 WAV、MP3、OGG 或 M4A 音频文件。");
    return null;
  }
  const extension = path.extname(source).toLowerCase();
  const soundDirectory = path.join(app.getPath("userData"), "notification-sounds");
  await mkdir(soundDirectory, { recursive: true });
  const target = path.join(soundDirectory, `custom${extension}`);
  await copyFile(source, target);
  await desktopNotifications?.update({ sound: { mode: "custom", path: target } });
  updatePendingCounts();
  return desktopNotifications?.getPreferences() ?? null;
}

async function playNotificationSound(sound: ReturnType<DesktopNotificationService["getPreferences"]>["sound"] | undefined): Promise<void> {
  if (!sound) return;
  if (sound.mode === "none") return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const audioPath = sound.mode === "custom"
      ? sound.path
      : app.isPackaged
        ? path.join(process.resourcesPath, "notification-chime.wav")
        : path.join(app.getAppPath(), "src/renderer/src/assets/notification-chime.wav");
    const extension = path.extname(audioPath).toLowerCase();
    const mime = extension === ".mp3" ? "audio/mpeg" : extension === ".ogg" ? "audio/ogg" : extension === ".m4a" ? "audio/mp4" : "audio/wav";
    const data = await readFile(audioPath);
    mainWindow.webContents.send(IPC.notificationSound, `data:${mime};base64,${data.toString("base64")}`);
  } catch (error) {
    console.warn("Could not play the configured Vibe Studio notification sound:", diagnosticError(error));
  }
}

function showDesktopNotification(message: import("./services/desktopNotifications").DesktopNotificationMessage): void {
  if (!Notification.isSupported()) return;
  const avatar = message.avatar?.startsWith("data:image/") ? nativeImage.createFromDataURL(message.avatar) : nativeImage.createEmpty();
  const fallbackIconPath = app.isPackaged ? path.join(process.resourcesPath, "app-icon-glass.ico") : path.join(app.getAppPath(), "src/renderer/src/assets/app-icon-glass.ico");
  const notification = new Notification({
    title: `Vibe Studio · ${message.title}`,
    body: message.body,
    // The default Web/Windows notification sound is intentionally suppressed;
    // all Vibe Studio notification sounds are played from our bundled audio file.
    silent: true,
    icon: avatar.isEmpty() ? fallbackIconPath : avatar
  });
  notification.on("click", () => showMainWindow(message.roomId));
  notification.show();
  if (message.sound.mode !== "none") void playNotificationSound(message.sound);
}

function createTray(): void {
  if (tray && !tray.isDestroyed()) return;
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "app-icon-glass.ico")
    : path.join(app.getAppPath(), "src/renderer/src/assets/app-icon-glass.ico");
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip("Vibe Studio");
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", () => showMainWindow());
  tray.on("double-click", () => showMainWindow());
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1040,
    minHeight: 680,
    icon: process.platform === "win32"
      ? app.isPackaged ? path.join(process.resourcesPath, "app-icon-glass.ico") : path.join(app.getAppPath(), "src/renderer/src/assets/app-icon-glass.ico")
      : undefined,
    backgroundColor: "#f7f7f5",
    show: false,
    title: "Vibe Studio",
    webPreferences: {
      preload: path.join(currentDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: browserPlugin !== null,
      autoplayPolicy: "no-user-gesture-required"
    }
  });
  mainWindow = window;
  window.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    window.hide();
  });
  browserPlugin?.attachToWindow(window);
  let rendererRecoveryAttempts = 0;
  let recoveryResetTimer: NodeJS.Timeout | undefined;
  window.once("ready-to-show", () => window.show());
  window.webContents.on("did-finish-load", () => {
    console.info("Vibe Studio renderer ready.");
    window.show();
    if (recoveryResetTimer) clearTimeout(recoveryResetTimer);
    recoveryResetTimer = setTimeout(() => { rendererRecoveryAttempts = 0; }, 30_000);
  });
  window.webContents.on("did-fail-load", (_event, code, description) => {
    console.error("Renderer load failed:", code, diagnosticError(new Error(description)));
    window.show();
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error("Renderer process exited:", diagnosticError(new Error(JSON.stringify(details))));
    if (rendererRecoveryAttempts >= 2 || window.isDestroyed()) return;
    rendererRecoveryAttempts += 1;
    setTimeout(() => {
      if (!window.isDestroyed() && mainWindow === window) window.webContents.reloadIgnoringCache();
    }, 250);
  });
  // Chat links must never navigate the app frame: in-app URLs stay, web links
  // open in the system browser, and everything else is ignored.
  const isAppUrl = (url: string): boolean => {
    if (process.env.ELECTRON_RENDERER_URL) return url.startsWith(process.env.ELECTRON_RENDERER_URL);
    return url.startsWith("file://");
  };
  window.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (/^https:/i.test(url)) void shell.openExternal(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:/i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.on("closed", () => {
    if (recoveryResetTimer) clearTimeout(recoveryResetTimer);
    if (mainWindow === window) mainWindow = null;
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL).catch((error: unknown) => {
      console.error("Could not load the Electron renderer:", diagnosticError(error));
      if (!window.isDestroyed()) window.show();
    });
  } else {
    void window.loadFile(path.join(currentDirectory, "../renderer/index.html")).catch((error: unknown) => {
      console.error("Could not load the Electron renderer:", diagnosticError(error));
      if (!window.isDestroyed()) window.show();
    });
  }
}

Menu.setApplicationMenu(null);
ipcMain.on(IPC.setTheme, (_event, theme: unknown) => {
  if (theme === "light" || theme === "dark") applyWindowTheme(theme);
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) { app.quit(); return; }
  try {
    await packagedUserDataReady;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Could not prepare Vibe Studio's installation-local data directory.", error);
    dialog.showErrorBox("Vibe Studio data migration failed", `Vibe Studio could not move its data into the installation folder. The original data was kept safe.\n\n${message}`);
    app.quit();
    return;
  }
  await mkdir(app.getPath("userData"), { recursive: true });
  app.setAppUserModelId("com.vibestudio.desktop");
  desktopNotifications = new DesktopNotificationService(
    path.join(app.getPath("userData"), "notification-preferences.json"),
    showDesktopNotification,
    (agentId) => {
      const agent = core?.getStatus().agents.find((candidate) => candidate.id === agentId);
      return agent ? { name: agent.name, avatar: agent.avatar } : undefined;
    }
  );
  await desktopNotifications.load();
  ipcMain.handle(IPC.notificationPreferencesGet, () => desktopNotifications?.getPreferences());
  ipcMain.handle(IPC.notificationPreferencesUpdate, (_event, patch: { enabled?: Partial<Record<NotificationCategory, boolean>>; sound?: NotificationSound }) => desktopNotifications?.update(patch));
  ipcMain.handle(IPC.notificationSoundChoose, () => chooseCustomNotificationSound());
  ipcMain.handle(IPC.notificationSoundPreview, () => playNotificationSound(desktopNotifications?.getPreferences().sound));
  // The renderer reports the persisted shell theme over `IPC.setTheme`; the
  // native frame, dialogs and embedded pages follow it from there.
  console.info("Vibe Studio Electron main ready.");
  protocol.handle("vibestudio-image", async (request) => {
    try {
      const url = new URL(request.url);
      const preview = url.protocol === "vibestudio-image:" && url.hostname === "preview"
        ? await desktopRuntime?.resolveImagePreview(url.pathname.replace(/^\//, ""))
        : null;
      if (!preview) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      const key = `${preview.path}\u0000${preview.size}\u0000${preview.mtimeMs}`;
      let thumbnail = generatedImageThumbnailCache.get(key);
      if (!thumbnail) {
        thumbnail = await sharp(preview.path, { limitInputPixels: 80_000_000, failOn: "error" })
          .rotate()
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
          .webp({ quality: 86, effort: 4 })
          .toBuffer();
        cacheImageThumbnail(key, thumbnail);
      } else {
        generatedImageThumbnailCache.delete(key);
        generatedImageThumbnailCache.set(key, thumbnail);
      }
      return new Response(new Uint8Array(thumbnail), {
        status: 200,
        headers: {
          "Content-Type": "image/webp",
          "Content-Length": String(thumbnail.byteLength),
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
          "Cross-Origin-Resource-Policy": "cross-origin",
          "X-Content-Type-Options": "nosniff"
        }
      });
    } catch (error) {
      console.warn("Generated image preview could not be decoded:", diagnosticError(error));
      return new Response(null, { status: 422, headers: { "Cache-Control": "no-store" } });
    }
  });
  protocol.handle("vibestudio-file", async (request) => {
    const url = new URL(request.url);
    const target = url.protocol === "vibestudio-file:" && url.hostname === "preview"
      ? await workspaceFiles?.resolvePreviewToken(url.pathname.replace(/^\//, ""))
      : null;
    if (!target) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

    const headers = new Headers({
      "Content-Type": target.mimeType,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(target.name)}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Range",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff"
    });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const rangeHeader = request.headers.get("range");
    let start = 0;
    let end = target.size - 1;
    let statusCode = 200;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match || (!match[1] && !match[2])) {
        return new Response(null, { status: 416, headers: { ...Object.fromEntries(headers), "Content-Range": `bytes */${target.size}` } });
      }
      if (match[1]) {
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), target.size - 1) : target.size - 1;
      } else {
        const suffixLength = Number(match[2]);
        start = Math.max(0, target.size - suffixLength);
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= target.size || end < start) {
        return new Response(null, { status: 416, headers: { ...Object.fromEntries(headers), "Content-Range": `bytes */${target.size}` } });
      }
      statusCode = 206;
      headers.set("Content-Range", `bytes ${start}-${end}/${target.size}`);
    }
    headers.set("Content-Length", String(end - start + 1));
    if (request.method === "HEAD") return new Response(null, { status: statusCode, headers });
    const stream = createReadStream(target.path, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, { status: statusCode, headers });
  });
  const database = new SqliteDatabase(app.getPath("userData"));
  const applicationState = new SqliteApplicationStateRepository(database);
  stateRepository = applicationState;
  const applicationData = new ApplicationDataApplicationService(applicationState, applicationState);
  const applicationRoot = app.getAppPath();
  const resourcesRoot = app.isPackaged ? process.resourcesPath : null;
  const initialWorkspacePath = app.isPackaged ? app.getPath("documents") : applicationRoot;
  const electronDesktop = new ElectronDesktopRuntime({
    initialWorkspacePath,
    generatedImagesRoot: path.join(resolveCodexHome(undefined, app.getPath("userData")).path, "generated_images"),
    workspaceRoots: () => [...new Set([
      ...applicationData.getWorkspaceRoots(),
      ...(manager?.workspace.paths ?? [])
    ])]
  });
  desktopRuntime = electronDesktop;
  const remoteWorkspace = new RemoteWorkspaceService(
    new SqliteRemoteConnectionRepository(database),
    safeStorage,
    (workspaceId) => applicationData.getWorkspaceFolderAssociations(workspaceId),
    () => applicationData.load()?.workspaces.flatMap((workspace) => {
      const record = workspace as { folderAssociations?: unknown; folders?: unknown };
      if (Array.isArray(record.folderAssociations)) return record.folderAssociations as import("../shared/contracts/workspace").WorkspaceFolderAssociation[];
      return Array.isArray(record.folders) ? record.folders.filter((folder): folder is string => typeof folder === "string").map((folder, index) => ({ id: `local-${index}`, kind: "local" as const, path: folder })) : [];
    }) ?? []
  );
  remoteWorkspaceService = remoteWorkspace;
  const agentSettings = new AgentSettingsApplicationService(applicationState);
  const applicationEvents = new ApplicationEventBus();
  const workspaceTodos = new WorkspaceTodoApplicationService(new SqliteWorkspaceTodoRepository(database), applicationEvents);
  const fileWorkbench = new FileWorkbenchService((workspaceId) => applicationData.getWorkspaceFolders(workspaceId));
  const workspaceFileAccess = new CompositeWorkspaceFileAccess(
    fileWorkbench,
    remoteWorkspace,
    (workspaceId) => applicationData.getWorkspaceFolderAssociations(workspaceId),
    () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())
  );
  workspaceFiles = new WorkspaceFileApplicationService(workspaceFileAccess, {
    createImagePreviewToken: (imagePath) => electronDesktop.workspaceImagePreview(imagePath),
    openPath: (filePath) => shell.openPath(filePath),
    openInFileExplorer: (filePath, isDirectory) => electronDesktop.openInFileExplorer(filePath, isDirectory),
    saveFileAs: (filePath) => electronDesktop.saveFileAs(filePath)
  });
  const emit = (event: CoreEvent) => {
    core?.publish(sanitizeEventForRenderer(event));
    desktopNotifications?.handle(event, !mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible());
    updatePendingCounts(event);
  };
  const permissions = new PermissionApplicationService(emit);
  applicationEvents.subscribe((event) => {
    if (event.type === "WorkspaceMcpOperation") {
      const { type: _eventType, ...operationEvent } = event;
      emit({ type: "workspace_mcp_operation", ...operationEvent });
      return;
    }
    const operation = event.type === "WorkspaceTodoCreated" ? "created"
      : event.type === "WorkspaceTodoDeleted" ? "deleted"
        : event.type === "WorkspaceTodoUpdated" ? "updated" : null;
    if (!operation) return;
    emit({ type: "workspace_todo_changed", workspaceId: event.workspaceId, todoId: event.todoId, operation });
  });
  const runtime = findNodeRuntime();
  const questions = new UserQuestionApplicationService(emit);
  const conversations = new ConversationApplicationService();
  const collaboration = new AgentCollaborationApplicationService({
    getAgentStatus: (roomId, agentId) => manager?.getCollaborationAgentStatus(roomId, agentId) ?? "offline",
    deliverMessage: (input) => manager?.deliverCollaborationMessage(input) ?? Promise.resolve(false)
  });
  const adapterRoot = app.isPackaged ? path.join(process.resourcesPath, "app.asar.unpacked") : applicationRoot;
  const pluginRuntime = new PluginRuntimeService({
    nodeRuntime: runtime ?? { path: process.execPath, version: process.versions.node, source: "electron" },
    hostEntryPath: path.join(adapterRoot, "dist", "main", "pluginHost.mjs")
  });
  pluginRuntime.subscribe((event) => {
    if (event.type === "browser-open-request") emit({ type: "plugin_browser_open_request", pluginId: event.pluginId, url: event.url });
  });
  const remoteToolPort: RemoteControlToolPort = {
    listConnections: () => remoteWorkspace.listConnections(),
    listDirectory: (workspaceId, connectionId, remotePath) => remoteWorkspace.listWorkspaceDirectory(workspaceId, connectionId, remotePath),
    readFile: (workspaceId, connectionId, remotePath) => remoteWorkspace.readWorkspaceFile(workspaceId, connectionId, remotePath),
    writeFile: (workspaceId, connectionId, remotePath, content) => remoteWorkspace.writeWorkspaceFile(workspaceId, connectionId, remotePath, content),
    executeCommand: (workspaceId, connectionId, cwd, command) => remoteWorkspace.executeWorkspaceCommand(workspaceId, connectionId, cwd, command),
    assertPathLinked: (workspaceId, connectionId, remotePath) => {
      if (!remoteWorkspace.isPathLinked(workspaceId, connectionId, remotePath)) throw new Error("The remote directory is outside folders linked to this workspace.");
    }
  };
  const mcpTools = new McpToolApplicationService({
    todos: workspaceTodos,
    communication: collaboration,
    questions,
    remote: remoteToolPort,
    permissions,
    agentPolicy: { getPermissionProfile: (agentId) => manager?.harnessAdministration.getPermissionProfile(agentId) ?? null },
    events: applicationEvents
  });
  const applicationApi = new McpApplicationApiService(() => {
    if (!core) throw new Error("Vibe Studio Core is not ready.");
    return core;
  }, new JsonlMcpAuditLog(path.join(app.getPath("userData"), "logs", "mcp-audit.jsonl")), (pluginId, toolId, input) => pluginRuntime.invokeTool(pluginId, toolId, input), async (toolId, input) => {
    if (!pluginCatalog) throw new Error("Plugin catalog is unavailable.");
    const pluginId = input.plugin_id as string;
    switch (toolId) {
      case "vibestudio_plugin_list": return pluginCatalog.getSnapshot();
      case "vibestudio_plugin_get": return pluginCatalog.getPlugin(pluginId);
      case "vibestudio_plugin_create": return pluginCatalog.createPlugin({ id: pluginId, name: input.name as string, description: input.description as string });
      case "vibestudio_plugin_update": return pluginCatalog.updatePlugin({ id: pluginId, name: input.name as string | undefined, description: input.description as string | undefined });
      case "vibestudio_plugin_set_enabled": return pluginCatalog.setEnabled(pluginId, input.enabled as boolean);
      case "vibestudio_plugin_remove": return pluginCatalog.removePlugin(pluginId);
      case "vibestudio_plugin_refresh": return pluginCatalog.refreshPlugin(pluginId);
      default: throw new Error(`Unknown plugin catalog tool '${toolId}'.`);
    }
  });
  const communication = new McpHostProcessService({
    nodeRuntime: runtime,
    entryPath: path.join(adapterRoot, "dist", "main", "mcpHost.mjs"),
    applicationApi,
    getPluginTools: () => pluginRuntime.listTools(),
    onUnexpectedExit: (registrations, exitCode) => manager?.handleMcpHostExit(registrations, exitCode)
  });
  const userDataPath = app.getPath("userData");
  const applicationWorkingDirectory = resolveApplicationWorkingDirectory(app.isPackaged ? process.resourcesPath : applicationRoot);
  const harnessInstallations = new HarnessInstallationApplicationService(new HarnessAdapterRegistry([
    registerCodexHarness({
      userDataPath,
      applicationWorkingDirectory,
      nodeModulesPath: app.isPackaged
        ? path.join(process.resourcesPath, "codex-acp-runtime", "node_modules")
        : path.join(applicationRoot, "build", "codex-acp-runtime", "node_modules"),
      runtime
    }),
    registerDshHarness({ userDataPath, applicationWorkingDirectory, runtime })
  ]));
  manager = new AcpManager(userDataPath, emit, {
    agentSettings,
    workspaceFolders: applicationData,
    applicationRoot: resourcesRoot ?? applicationRoot,
    resourcesRoot,
    initialWorkspacePath,
    openExternal: (url) => shell.openExternal(url),
    collaboration, conversations, communication, questions, permissions, runtime, installations: harnessInstallations
  });
  pluginCatalog = new PluginCatalogService(userDataPath, app.isPackaged ? path.join(process.resourcesPath, "vibe-studio-plugins") : path.join(applicationRoot, "assets", "bundled-plugins"), pluginRuntime);
  await pluginCatalog.initialize();
  const pluginFrameAncestor = (() => {
    try {
      const origin = process.env.ELECTRON_RENDERER_URL ? new URL(process.env.ELECTRON_RENDERER_URL).origin : "file:";
      return origin.startsWith("http://") || origin.startsWith("https://") ? origin : "file:";
    } catch { return "file:"; }
  })();
  const servePluginAsset = async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      const pluginId = url.hostname;
      const descriptor = pluginCatalog?.getSnapshot().plugins.find((plugin) => plugin.id === pluginId && plugin.enabled && plugin.status === "running");
      const root = pluginCatalog?.getPluginDirectory(pluginId);
      if ((url.protocol !== "vibestudio-plugin:" && url.protocol !== "microlink-plugin:") || !descriptor || !root) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
      const relativePath = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
      const target = resolvePluginRelativePath(root, relativePath);
      const info = await lstat(target);
      const canonicalRoot = await realpath(root);
      const canonicalTarget = await realpath(target);
      if (!info.isFile() || info.isSymbolicLink() || !canonicalTarget.startsWith(`${canonicalRoot}${path.sep}`)) return new Response(null, { status: 404 });
      const extension = path.extname(canonicalTarget).toLowerCase();
      let content = await readFile(canonicalTarget);
      if (extension === ".html") {
        const bridge = `<script>(()=>{const channel="vibestudio-plugin";const pending=new Map();let sequence=0;const bridge={...(window.vibestudio&&typeof window.vibestudio==="object"?window.vibestudio:{})};window.addEventListener("message",event=>{if(event.source!==parent||!event.data||event.data.channel!==channel||typeof event.data.id!=="string")return;const request=pending.get(event.data.id);if(!request)return;pending.delete(event.data.id);clearTimeout(request.timer);if(event.data.ok)request.resolve(event.data.result);else request.reject(new Error(event.data.error||"Plugin request failed."));});bridge.refreshPlugin=()=>new Promise((resolve,reject)=>{const id="refresh-"+(++sequence)+"-"+Date.now();const timer=setTimeout(()=>{pending.delete(id);reject(new Error("Plugin refresh timed out."));},30000);pending.set(id,{resolve,reject,timer});parent.postMessage({channel,type:"refresh-plugin",id},"*");});window.vibestudio=bridge;})();</script>`;
        const html = content.toString("utf8");
        content = Buffer.from(/<head(?:\s[^>]*)?>/i.test(html) ? html.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${bridge}`) : `${bridge}${html}`, "utf8");
      }
      const mime = ({ ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff": "font/woff", ".woff2": "font/woff2" } as Record<string, string>)[extension] ?? "application/octet-stream";
      // The panel host is the only allowed frame ancestor; the iframe itself also uses sandbox.
      const contentSecurityPolicy = `default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: http:; frame-ancestors ${pluginFrameAncestor}`;
      return new Response(new Uint8Array(content), { headers: { "Content-Type": mime, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": contentSecurityPolicy } });
    } catch { return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }); }
  };
  protocol.handle("vibestudio-plugin", servePluginAsset);
  protocol.handle("microlink-plugin", servePluginAsset);
  pluginCatalog.subscribe(() => {
    manager?.sessions.invalidateSkillCatalog();
    void communication.updatePluginTools(pluginRuntime.listTools());
  });
  core = new CoreService(
    { sessions: manager.sessions, harnessAdministration: manager.harnessAdministration, attachments: manager.attachments, communication: manager.communicationRuntime },
    applicationData,
    questions,
    { workspaceTodos, remoteWorkspace, workspaceFiles, permissions, mcpTools, plugins: pluginCatalog }
  );
  await manager.initialize();
  console.info("Vibe Studio Agent services ready.");
  const initialSnapshot = core.getSnapshot();
  for (const request of initialSnapshot.pendingPermissions) pendingApprovals.set(request.approvalId, request.roomId);
  for (const request of initialSnapshot.pendingQuestions) pendingQuestions.set(request.questionId, request.roomId);
  createTray();
  browserPlugin = new BuiltInBrowserPlugin((items) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.downloadsEvent, items);
  });
  browserPlugin.register();
  registerIpcHandlers(core, electronDesktop, pluginCatalog, () => updatePendingCounts());
  registerWorkspaceTodoIpcHandlers(core);
  terminalPlugin.register();
  registerRemoteWorkspaceIpcHandlers(core);
  createWindow();
  if (showWindowAfterStartup) showMainWindow();
  console.info("Vibe Studio window created.");

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
}).catch((error: unknown) => {
  console.error("Vibe Studio startup failed:", diagnosticError(error));
  app.quit();
});

app.on("before-quit", (event) => {
  if (!hasSingleInstanceLock) return;
  isQuitting = true;
  if (shutdownCompleted) return;
  event.preventDefault();
  if (shutdownStarted) return;
  shutdownStarted = true;
  void (async () => {
    try { await flushRendererApplicationData(); }
    catch (error) { console.error("Could not flush renderer application data before exit:", diagnosticError(error)); }
    try { await manager?.dispose(); }
    catch (error) { console.error("Could not shut down Agent services cleanly:", diagnosticError(error)); }
    finally {
      core?.dispose();
      await pluginCatalog?.dispose();
      pluginCatalog = null;
      browserPlugin?.dispose();
      browserPlugin = null;
      terminalPlugin.dispose();
      desktopRuntime?.dispose();
      desktopRuntime = null;
      workspaceFiles?.dispose();
      remoteWorkspaceService?.dispose();
      remoteWorkspaceService = null;
      stateRepository?.close();
      if (tray && !tray.isDestroyed()) tray.destroy();
      tray = null;
      shutdownCompleted = true;
      app.quit();
    }
  })();
});
app.on("window-all-closed", () => {
  // The tray owns the background lifetime. Use its explicit Exit command to
  // shut down Core and the active Harness sessions.
});
