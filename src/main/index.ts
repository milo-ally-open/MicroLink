import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, protocol, safeStorage, shell } from "electron";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { createReadStream } from "node:fs";
import { cp, lstat, mkdir, readdir, readlink, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { AcpManager } from "./services/acp/AcpManager";
import { DownloadManager, registerDownloadHandlers } from "./ipc/downloads";
import { registerIpcHandlers } from "./ipc/registerHandlers";
import { registerWorkspaceTodoIpcHandlers } from "./ipc/workspaceTodoHandlers";
import { registerTerminalIpcHandlers } from "./ipc/terminalHandlers";
import { registerRemoteWorkspaceIpcHandlers } from "./ipc/remoteWorkspaceHandlers";
import { sanitizeEventForRenderer } from "./ipc/sanitizeEvent";
import { diagnosticError } from "./utils/diagnosticLog";
import { IPC } from "../shared/ipc";
import type { AcpEvent } from "../shared/contracts/events";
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
import { SqliteRemoteConnectionRepository } from "./infrastructure/SqliteRemoteConnectionRepository";
import { RemoteWorkspaceService } from "./infrastructure/RemoteWorkspaceService";
import { JsonlMcpAuditLog } from "./infrastructure/JsonlMcpAuditLog";
import { findNodeRuntime } from "./utils/nodeRuntime";
import { McpApplicationApiService } from "./services/mcp/McpApplicationApiService";
import { McpHostProcessService } from "./services/mcp/McpHostProcessService";
import { McpQuestionService } from "./services/mcp/McpQuestionService";
import { UserQuestionApplicationService } from "../core/application/communication/UserQuestionApplicationService";
import { FileWorkbenchService } from "./services/workspace/FileWorkbenchService";
import { CompositeWorkspaceFileAccess } from "./infrastructure/CompositeWorkspaceFileAccess";
import { HarnessInstallationApplicationService } from "../core/application/harness/HarnessInstallationApplicationService";
import { LocalHarnessInstallationProvider } from "./infrastructure/LocalHarnessInstallationProvider";
import { TerminalService } from "./services/terminal/TerminalService";
import { ElectronDesktopRuntime } from "./desktop/ElectronDesktopRuntime";
import { resolveCodexHome } from "./services/acp/common/harnessAccountHome";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | null = null;
let manager: AcpManager | null = null;
let core: CoreService | null = null;
let desktopRuntime: ElectronDesktopRuntime | null = null;
let downloads: DownloadManager | null = null;
const terminalService = new TerminalService();
let workspaceFiles: WorkspaceFileApplicationService | null = null;
let stateRepository: SqliteApplicationStateRepository | null = null;
let remoteWorkspaceService: RemoteWorkspaceService | null = null;
let shutdownStarted = false;
let shutdownCompleted = false;
const generatedImageThumbnailCache = new Map<string, Buffer>();
let generatedImageThumbnailCacheBytes = 0;
const MAX_IMAGE_THUMBNAIL_CACHE_BYTES = 64 * 1024 * 1024;
const MAX_IMAGE_THUMBNAIL_CACHE_ENTRIES = 64;
let packagedUserDataReady: Promise<void> = Promise.resolve();

async function collectUserDataManifest(root: string): Promise<Map<string, string>> {
  const manifest = new Map<string, string>();
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = path.relative(root, absolutePath).replaceAll(path.sep, "/");
      if (entry.isSymbolicLink()) {
        manifest.set(relativePath, `link:${await readlink(absolutePath)}`);
      } else if (entry.isDirectory()) {
        manifest.set(relativePath, "directory");
        await visit(absolutePath);
      } else if (entry.isFile()) {
        manifest.set(relativePath, `file:${(await lstat(absolutePath)).size}`);
      }
    }
  };
  await visit(root);
  return manifest;
}

async function preparePortableUserData(target: string, legacyPaths: string[]): Promise<void> {
  const migrationMarker = path.join(target, ".microlink-portable-data.json");
  const legacyPath = legacyPaths.find((candidate) => existsSync(candidate));
  await mkdir(target, { recursive: true });

  if (existsSync(migrationMarker)) {
    if (legacyPath) {
      try {
        await rm(legacyPath, { recursive: true, force: false });
        console.info(`Removed the already-migrated MicroLink data copy from ${legacyPath}.`);
      } catch (error) {
        console.warn(`MicroLink is using ${target}, but the old data copy remains at ${legacyPath}.`, error);
      }
    }
    return;
  }

  if (legacyPath && path.resolve(legacyPath).toLowerCase() !== path.resolve(target).toLowerCase()) {
    await cp(legacyPath, target, { recursive: true, force: true, preserveTimestamps: true });

    const sourceManifest = await collectUserDataManifest(legacyPath);
    const targetManifest = await collectUserDataManifest(target);
    for (const [relativePath, expected] of sourceManifest) {
      if (targetManifest.get(relativePath) !== expected) {
        throw new Error(`User data migration verification failed at ${relativePath}; the original data remains at ${legacyPath}.`);
      }
    }
  }

  await writeFile(migrationMarker, JSON.stringify({ source: legacyPath ?? null, verifiedAt: new Date().toISOString() }, null, 2), "utf8");
  if (legacyPath) {
    try {
      await rm(legacyPath, { recursive: true, force: false });
      console.info(`Migrated MicroLink data from ${legacyPath} to ${target}; verified the copy and removed the old data directory.`);
    } catch (error) {
      console.warn(`MicroLink data is active at ${target}, but the old data copy could not be removed from ${legacyPath}.`, error);
    }
  }
}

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
  scheme: "microlink-image",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}, {
  scheme: "microlink-file",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

if (!app.isPackaged) {
  const defaultDevelopmentUserData = path.join(app.getAppPath(), ".dev-microlink-data");
  const developmentUserData = process.env.MICROLINK_DEV_USER_DATA?.trim() || defaultDevelopmentUserData;
  const legacyDevelopmentData = path.join(app.getAppPath(), ".dev-user-data");
  if (path.resolve(developmentUserData) === path.resolve(defaultDevelopmentUserData) &&
      !existsSync(path.join(developmentUserData, "microlink.sqlite3")) && existsSync(legacyDevelopmentData)) {
    cpSync(legacyDevelopmentData, developmentUserData, { recursive: true, force: false });
  }
  mkdirSync(developmentUserData, { recursive: true });
  app.setPath("userData", developmentUserData);
} else if (process.env.MICROLINK_PACKAGE_SMOKE_TEST === "1" && process.env.MICROLINK_PACKAGE_SMOKE_DATA?.trim()) {
  // Isolate package boot validation from the current user's real data and skip
  // legacy-data migration/removal during automated install smoke tests.
  const smokeDataPath = path.resolve(process.env.MICROLINK_PACKAGE_SMOKE_DATA);
  packagedUserDataReady = Promise.resolve();
  app.setPath("userData", smokeDataPath);
  app.setPath("sessionData", path.join(smokeDataPath, "Session Data"));
  app.setPath("crashDumps", path.join(smokeDataPath, "Crashpad"));
} else {
  const appDataPath = app.getPath("appData");
  const installRoot = path.dirname(app.getPath("exe"));
  const userDataPath = path.join(installRoot, "data");
  const legacyUserDataPaths = [
    path.join(appDataPath, "MicroLink"),
    path.join(appDataPath, "同频开发版"),
    path.join(appDataPath, "同频"),
    path.join(appDataPath, "tongpin-electron")
  ].filter((candidate) => path.resolve(candidate) !== path.resolve(userDataPath));
  packagedUserDataReady = preparePortableUserData(userDataPath, legacyUserDataPaths);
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

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: "#f7f7f5",
    show: false,
    title: "MicroLink",
    webPreferences: {
      preload: path.join(currentDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });
  mainWindow = window;
  // Webview downloads need an explicit owner: Electron has no download shelf and
  // its native writer cannot open a file under MicroLink's restricted token.
  downloads?.attach(window.webContents.session);
  // The in-app browser card is the only webview host. Strip anything that would
  // give a sign-in page Node access, and only allow http(s) pages.
  window.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    delete (webPreferences as { preload?: string }).preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (!/^https?:/i.test(params.src)) event.preventDefault();
  });
  window.webContents.on("did-attach-webview", (_event, contents) => {
    downloads?.attach(contents.session);
    contents.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
    // Popups (including download links with target="_blank") must not create a
    // second blank window: load them in the same webview so the download handler
    // sees the response and the page stays where it is.
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void contents.loadURL(url);
      return { action: "deny" };
    });
  });
  let rendererRecoveryAttempts = 0;
  let recoveryResetTimer: NodeJS.Timeout | undefined;
  window.once("ready-to-show", () => window.show());
  window.webContents.on("did-finish-load", () => {
    console.info("MicroLink renderer ready.");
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
  try {
    await packagedUserDataReady;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Could not prepare MicroLink's installation-local data directory.", error);
    dialog.showErrorBox("MicroLink data migration failed", `MicroLink could not move its data into the installation folder. The original data was kept safe.\n\n${message}`);
    app.quit();
    return;
  }
  await mkdir(app.getPath("userData"), { recursive: true });
  // The renderer reports the persisted shell theme over `IPC.setTheme`; the
  // native frame, dialogs and embedded pages follow it from there.
  console.info("MicroLink Electron main ready.");
  protocol.handle("microlink-image", async (request) => {
    try {
      const url = new URL(request.url);
      const preview = url.protocol === "microlink-image:" && url.hostname === "preview"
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
  protocol.handle("microlink-file", async (request) => {
    const url = new URL(request.url);
    const target = url.protocol === "microlink-file:" && url.hostname === "preview"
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
    openPath: (filePath) => shell.openPath(filePath)
  });
  const emit = (event: AcpEvent) => {
    core?.publish(sanitizeEventForRenderer(event));
  };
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
  const applicationApi = new McpApplicationApiService(workspaceTodos, {
    listAgents: (roomId, sourceAgentId) => collaboration.listAgents(roomId, sourceAgentId),
    sendMessage: async (roomId, sourceAgentId, targetAgentId, message) => collaboration.sendMessage(roomId, sourceAgentId, targetAgentId, message),
    askUserQuestion: (input) => questions.ask(input)
  }, applicationEvents, new JsonlMcpAuditLog(path.join(app.getPath("userData"), "logs", "mcp-audit.jsonl")), {
    listDirectory: (workspaceId, connectionId, remotePath) => remoteWorkspace.listWorkspaceDirectory(workspaceId, connectionId, remotePath),
    readFile: (workspaceId, connectionId, remotePath) => remoteWorkspace.readWorkspaceFile(workspaceId, connectionId, remotePath),
    writeFile: (workspaceId, connectionId, remotePath, content) => remoteWorkspace.writeWorkspaceFile(workspaceId, connectionId, remotePath, content),
    executeCommand: (workspaceId, connectionId, cwd, command) => remoteWorkspace.executeWorkspaceCommand(workspaceId, connectionId, cwd, command),
    assertPathLinked: (workspaceId, connectionId, remotePath) => {
      if (!remoteWorkspace.isPathLinked(workspaceId, connectionId, remotePath)) throw new Error("The remote directory is outside folders linked to this workspace.");
    },
    getPermissionProfile: (agentId) => {
      const agent = manager?.getStatus().agents.find((candidate) => candidate.id === agentId);
      return agent ? { ...agent.permission, harnessProfile: agent.harnessProfile } : null;
    },
    approveCommand: async ({ roomId, agentId, language, connectionId, cwd, command }) => {
      if (!manager) return false;
      const commandPreview = command.length > 1000 ? `${command.slice(0, 1000)}…` : command;
      const labels = language === "en"
        ? { title: "Approve remote command", description: `Run on ${remoteWorkspace.listConnections().find((item) => item.id === connectionId)?.name ?? connectionId} from ${cwd}?\n\nCommand: ${commandPreview}`, allow: "Run once", reject: "Reject" }
        : language === "ja"
          ? { title: "リモートコマンドを承認", description: `${remoteWorkspace.listConnections().find((item) => item.id === connectionId)?.name ?? connectionId} の ${cwd} で実行しますか？\n\nコマンド: ${commandPreview}`, allow: "今回実行", reject: "拒否" }
          : { title: "批准远程命令", description: `是否在 ${remoteWorkspace.listConnections().find((item) => item.id === connectionId)?.name ?? connectionId} 的 ${cwd} 中运行？\n\n命令：${commandPreview}`, allow: "仅执行一次", reject: "拒绝" };
      const optionId = await manager.permissions.request({
        roomId, agentId, source: "client-fs", scope: "once", title: labels.title,
        description: labels.description, toolCall: { connectionId, cwd, command },
        options: [{ optionId: "allow_once", name: labels.allow, kind: "allow_once" }, { optionId: "reject_once", name: labels.reject, kind: "reject_once" }]
      });
      return optionId === "allow_once";
    }
  });
  const communication = new McpHostProcessService({
    nodeRuntime: runtime,
    entryPath: path.join(adapterRoot, "dist", "main", "mcpHost.mjs"),
    applicationApi,
    onUnexpectedExit: (registrations, exitCode) => manager?.handleMcpHostExit(registrations, exitCode)
  });
  const userDataPath = app.getPath("userData");
  const harnessInstallations = new HarnessInstallationApplicationService(new LocalHarnessInstallationProvider({
    userDataPath,
    applicationRoot: app.isPackaged ? process.resourcesPath : applicationRoot,
    codexAcpNodeModulesPath: app.isPackaged
      ? path.join(process.resourcesPath, "codex-acp-runtime", "node_modules")
      : path.join(applicationRoot, "build", "codex-acp-runtime", "node_modules"),
    runtime
  }));
  manager = new AcpManager(userDataPath, emit, {
    agentSettings,
    workspaceFolders: applicationData,
    applicationRoot: resourcesRoot ?? applicationRoot,
    resourcesRoot,
    initialWorkspacePath,
    openExternal: (url) => shell.openExternal(url),
    collaboration, conversations, communication, questions, runtime, installations: harnessInstallations
  });
  core = new CoreService(manager, applicationData, questions, { workspaceTodos, remoteWorkspace, workspaceFiles });
  await manager.initialize();
  console.info("MicroLink Agent services ready.");
  downloads = new DownloadManager((items) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.downloadsEvent, items);
  });
  registerDownloadHandlers(downloads);
  registerIpcHandlers(core, electronDesktop);
  registerWorkspaceTodoIpcHandlers(core);
  registerTerminalIpcHandlers(terminalService);
  registerRemoteWorkspaceIpcHandlers(core);
  createWindow();
  console.info("MicroLink window created.");

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch((error: unknown) => {
  console.error("MicroLink startup failed:", diagnosticError(error));
  app.quit();
});

app.on("before-quit", (event) => {
  if (shutdownCompleted) return;
  event.preventDefault();
  if (shutdownStarted) return;
  shutdownStarted = true;
  void (async () => {
    try { await manager?.dispose(); }
    catch (error) { console.error("Could not shut down Agent services cleanly:", diagnosticError(error)); }
    finally {
      terminalService.dispose();
      desktopRuntime?.dispose();
      desktopRuntime = null;
      workspaceFiles?.dispose();
      remoteWorkspaceService?.dispose();
      remoteWorkspaceService = null;
      stateRepository?.close();
      shutdownCompleted = true;
      app.quit();
    }
  })();
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
