import { contextBridge, ipcRenderer, webFrame } from "electron";
import { IPC, type IpcContract } from "../shared/ipc";
import type { CoreEventEnvelope, CoreSnapshot } from "../shared/contracts/core";
import type { CoreEvent } from "../shared/contracts/events";
import { projectCoreEventForConnection, scopeWorkspaceWatchId } from "./coreEventRouting";
import type { AgentId, AgentUpdate } from "../shared/contracts/agent";
import type { HarnessConfiguration, HarnessId } from "../shared/contracts/harness";
import type { CoreClient, DesktopApi, DesktopCapabilities } from "../shared/contracts/ipc";
import type { DownloadItem } from "../shared/contracts/downloads";
import type { ApplicationDataCommand } from "../shared/contracts/application";
import type { PromptRequest, StartAttachmentUploadRequest } from "../shared/contracts/acp";
import type { RemoteConnectionInput, WorkspaceTodoStatus, WorkspaceWatchTarget } from "../shared/contracts/workspace";

function invokeIpc<K extends keyof IpcContract>(channel: K, ...args: IpcContract[K]["args"]): Promise<IpcContract[K]["result"]> {
  return ipcRenderer.invoke(channel, ...args) as Promise<IpcContract[K]["result"]>;
}

let coreEventCleanup: (() => void) | null = null;
let corePrimaryEventListener: ((event: CoreEventEnvelope) => void) | null = null;
const coreEventListeners = new Set<(event: CoreEvent) => void>();
const coreConnectionId = crypto.randomUUID();

function dispatchCoreEvent(envelope: CoreEventEnvelope): void {
  const projected = projectCoreEventForConnection(envelope, coreConnectionId);
  if (!projected) return;
  try { corePrimaryEventListener?.(projected); }
  catch (error) { console.error("Core event handler failed:", error); }
  for (const listener of coreEventListeners) {
    try { listener(projected.event); }
    catch (error) { console.error("Core event subscriber failed:", error); }
  }
}

const api: DesktopApi = {
  connectCore: async (listener: (event: CoreEventEnvelope) => void) => {
    coreEventCleanup?.();
    corePrimaryEventListener = listener;
    const connectionId = coreConnectionId;
    let snapshotSequence: number | null = null;
    const buffered: CoreEventEnvelope[] = [];
    const handler = (_event: Electron.IpcRendererEvent, id: string, envelope: CoreEventEnvelope) => {
      if (id !== connectionId) return;
      if (snapshotSequence === null) buffered.push(envelope);
      else if (envelope.sequence > snapshotSequence) dispatchCoreEvent(envelope);
    };
    ipcRenderer.on(IPC.coreEvent, handler);
    coreEventCleanup = () => ipcRenderer.removeListener(IPC.coreEvent, handler);
    try {
      const snapshot = await ipcRenderer.invoke(IPC.coreConnect, connectionId) as CoreSnapshot;
      snapshotSequence = snapshot.sequence;
      for (const envelope of buffered) if (envelope.sequence > snapshotSequence) dispatchCoreEvent(envelope);
      return snapshot;
    } catch (error) {
      coreEventCleanup?.();
      coreEventCleanup = null;
      corePrimaryEventListener = null;
      throw error;
    }
  },
  disconnectCore: async () => {
    coreEventCleanup?.();
    coreEventCleanup = null;
    corePrimaryEventListener = null;
    await ipcRenderer.invoke(IPC.coreDisconnect);
  },
  loadAppData: () => ipcRenderer.invoke(IPC.loadAppData),
  updateAppData: (command: ApplicationDataCommand) => ipcRenderer.invoke(IPC.appDataCommand, command),
  onAppDataFlushRequested: (listener: (requestId: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string) => listener(requestId);
    ipcRenderer.on(IPC.appDataFlushRequest, handler);
    return () => ipcRenderer.removeListener(IPC.appDataFlushRequest, handler);
  },
  completeAppDataFlush: (requestId: string) => ipcRenderer.send(IPC.appDataFlushComplete, requestId),
  getStatus: () => ipcRenderer.invoke(IPC.status),
  listAgentSkills: (workspaceId: string, agentIds: AgentId[]) => ipcRenderer.invoke(IPC.agentSkills, workspaceId, agentIds),
  setPluginEnabled: (pluginId: string, enabled: boolean) => invokeIpc(IPC.pluginEnabled, pluginId, enabled),
  refreshPlugin: (pluginId: string) => invokeIpc(IPC.pluginRefresh, pluginId),
  removePlugin: (pluginId: string) => invokeIpc(IPC.pluginRemove, pluginId),
  openPluginDirectory: () => invokeIpc(IPC.pluginDirectoryOpen),
  invokePluginAction: (pluginId: string, actionId: string, input: unknown) => invokeIpc(IPC.pluginAction, pluginId, actionId, input),
  prompt: (request: PromptRequest) => ipcRenderer.invoke(IPC.prompt, request),
  deleteConversation: (roomId: string) => ipcRenderer.invoke(IPC.deleteConversation, roomId),
  cancel: (roomId: string) => ipcRenderer.invoke(IPC.cancel, roomId),
  cancelAgent: (roomId: string, agentId: AgentId) => ipcRenderer.invoke(IPC.cancelAgent, roomId, agentId),
  configureAgents: (agents: AgentUpdate[]) => ipcRenderer.invoke(IPC.configureAgents, agents),
  configureHarnesses: (harnesses: HarnessConfiguration[]) => ipcRenderer.invoke(IPC.configureHarnesses, harnesses),
  refreshHarnessInstallations: (harnesses?: HarnessConfiguration[]) => ipcRenderer.invoke(IPC.refreshHarnessInstallations, harnesses),
  testHarnessConfiguration: (harness: HarnessConfiguration) => ipcRenderer.invoke(IPC.testHarnessConfiguration, harness),
  chooseHarnessExecutable: () => ipcRenderer.invoke(IPC.chooseHarnessExecutable),
  chooseHarnessDirectory: () => ipcRenderer.invoke(IPC.chooseHarnessDirectory),
  listAgentModels: (agentId: AgentId, modelOverride?: string) => ipcRenderer.invoke(IPC.listAgentModels, agentId, modelOverride),
  getAgentCapabilities: (agentId: AgentId) => ipcRenderer.invoke(IPC.agentCapabilities, agentId),
  authenticateAgent: (agentId: AgentId) => ipcRenderer.invoke(IPC.authenticateAgent, agentId),
  authenticateHarness: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.authenticateHarness, harnessId),
  startDeepSeekLogin: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.deepseekLoginStart, harnessId),
  getDeepSeekLoginState: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.deepseekLoginState, harnessId),
  cancelDeepSeekLogin: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.deepseekLoginCancel, harnessId),
  startCodexLogin: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.codexLoginStart, harnessId),
  getCodexLoginState: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.codexLoginState, harnessId),
  cancelCodexLogin: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.codexLoginCancel, harnessId),
  getHarnessUsage: (harnessId: HarnessId) => ipcRenderer.invoke(IPC.harnessUsage, harnessId),
  hasDeepSeekUsageApiKey: () => ipcRenderer.invoke(IPC.deepSeekUsageApiKeyStatus),
  saveDeepSeekUsageApiKey: (apiKey: string) => ipcRenderer.invoke(IPC.saveDeepSeekUsageApiKey, apiKey),
  openExternal: (url: string) => ipcRenderer.invoke(IPC.openExternal, url),
  startAttachmentUpload: (request: StartAttachmentUploadRequest) => ipcRenderer.invoke(IPC.startAttachmentUpload, request),
  writeAttachmentUploadChunk: (uploadId: string, index: number, chunk: Uint8Array) => ipcRenderer.invoke(IPC.writeAttachmentUploadChunk, uploadId, index, chunk),
  finishAttachmentUpload: (uploadId: string) => ipcRenderer.invoke(IPC.finishAttachmentUpload, uploadId),
  abortAttachmentUpload: (uploadId: string) => ipcRenderer.invoke(IPC.abortAttachmentUpload, uploadId),
  generatedImagePreview: (path: string) => ipcRenderer.invoke(IPC.generatedImagePreview, path),
  previewWorkspaceImage: (path: string) => ipcRenderer.invoke(IPC.workspaceImagePreview, path),
  openWorkspacePath: (path: string) => ipcRenderer.invoke(IPC.openWorkspacePath, path),
  listWorkspaceDirectory: (workspaceId: string, folderIndex: number, relativePath?: string) => ipcRenderer.invoke(IPC.workspaceFilesList, workspaceId, folderIndex, relativePath),
  createWorkspaceTextFile: (workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string) => ipcRenderer.invoke(IPC.workspaceTextCreate, workspaceId, folderIndex, relativeDirectory, fileName),
  readWorkspaceTextFile: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceTextRead, workspaceId, folderIndex, relativePath),
  writeWorkspaceTextFile: (workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false) => ipcRenderer.invoke(IPC.workspaceTextWrite, workspaceId, folderIndex, relativePath, content, expectedRevision, overwriteExternal),
  startWorkspaceWatch: (workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[]) => ipcRenderer.invoke(IPC.workspaceWatchStart, workspaceId, scopeWorkspaceWatchId(coreConnectionId, subscriptionId), targets),
  stopWorkspaceWatch: (subscriptionId: string) => ipcRenderer.invoke(IPC.workspaceWatchStop, scopeWorkspaceWatchId(coreConnectionId, subscriptionId)),
  onCoreEvent: (listener: (event: CoreEvent) => void) => {
    coreEventListeners.add(listener);
    return () => coreEventListeners.delete(listener);
  },
  previewWorkspaceFile: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFilePreview, workspaceId, folderIndex, relativePath),
  openExternalWorkspaceFile: (filePath: string) => ipcRenderer.invoke(IPC.workspaceExternalFileOpen, filePath),
  listWorkspaceNotebookKernels: () => ipcRenderer.invoke(IPC.workspaceNotebookKernels),
  importWorkspaceMarkdownImage: (workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array) => ipcRenderer.invoke(IPC.workspaceMarkdownImageImport, workspaceId, folderIndex, markdownPath, fileName, content),
  previewWorkspaceMarkdownImage: (workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string) => ipcRenderer.invoke(IPC.workspaceMarkdownImagePreview, workspaceId, folderIndex, markdownPath, imageSource),
  openWorkspaceFile: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFileOpen, workspaceId, folderIndex, relativePath),
  openWorkspacePathInExplorer: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspacePathExplorer, workspaceId, folderIndex, relativePath),
  saveWorkspaceFileAs: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFileSaveAs, workspaceId, folderIndex, relativePath),
  readWorkspaceFileForChat: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFileChatRead, workspaceId, folderIndex, relativePath),
  listWorkspaceTodos: (workspaceId: string) => invokeIpc(IPC.workspaceTodosList, workspaceId),
  createWorkspaceTodo: (workspaceId: string, title: string, description = "") => invokeIpc(IPC.workspaceTodoCreate, workspaceId, title, description),
  updateWorkspaceTodo: (workspaceId: string, todoId: string, patch: { title?: string; description?: string; status?: WorkspaceTodoStatus }) => invokeIpc(IPC.workspaceTodoUpdate, workspaceId, todoId, patch),
  deleteWorkspaceTodo: (workspaceId: string, todoId: string) => invokeIpc(IPC.workspaceTodoDelete, workspaceId, todoId),
  copyGeneratedImage: (path: string) => ipcRenderer.invoke(IPC.copyGeneratedImage, path),
  startCommunication: () => ipcRenderer.invoke(IPC.startCommunication),
  setZoomLevel: (level: number) => {
    if (Number.isFinite(level)) webFrame.setZoomLevel(Math.max(-5, Math.min(5, level)));
  },
  setTheme: (theme: "light" | "dark") => {
    if (theme === "light" || theme === "dark") ipcRenderer.send(IPC.setTheme, theme);
  },
  createTerminal: (sessionId: string, cwd?: string) => invokeIpc(IPC.terminalCreate, sessionId, cwd),
  writeTerminal: (sessionId: string, data: string) => invokeIpc(IPC.terminalWrite, sessionId, data),
  resizeTerminal: (sessionId: string, columns: number, rows: number) => invokeIpc(IPC.terminalResize, sessionId, columns, rows),
  closeTerminal: (sessionId: string) => invokeIpc(IPC.terminalClose, sessionId),
  readTerminalClipboard: () => invokeIpc(IPC.terminalClipboardRead),
  writeTerminalClipboard: (text: string) => invokeIpc(IPC.terminalClipboardWrite, text),
  onTerminalData: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof listener>[0]) => listener(payload);
    ipcRenderer.on(IPC.terminalData, handler);
    return () => ipcRenderer.removeListener(IPC.terminalData, handler);
  },
  onTerminalExit: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof listener>[0]) => listener(payload);
    ipcRenderer.on(IPC.terminalExit, handler);
    return () => ipcRenderer.removeListener(IPC.terminalExit, handler);
  },
  chooseWorkspaceFolders: () => ipcRenderer.invoke(IPC.chooseWorkspaceFolders),
  listRemoteConnections: () => invokeIpc(IPC.remoteConnectionsList),
  testRemoteConnection: (input: RemoteConnectionInput, trustedFingerprint?: string) => invokeIpc(IPC.remoteConnectionTest, input, trustedFingerprint),
  saveRemoteConnection: (input: RemoteConnectionInput, trustedFingerprint: string) => invokeIpc(IPC.remoteConnectionSave, input, trustedFingerprint),
  deleteRemoteConnection: (connectionId: string) => invokeIpc(IPC.remoteConnectionDelete, connectionId),
  browseRemoteDirectory: (connectionId: string, remotePath: string) => invokeIpc(IPC.remoteDirectoryBrowse, connectionId, remotePath),
  respondPermission: (approvalId: string, optionId: string) => ipcRenderer.invoke(IPC.respondPermission, approvalId, optionId),
  answerQuestion: (questionId: string, action: "accept" | "cancel", answer?: string) => ipcRenderer.invoke(IPC.answerQuestion, questionId, action, answer),
  listDownloads: () => ipcRenderer.invoke(IPC.downloadsList),
  cancelDownload: (id: string) => ipcRenderer.invoke(IPC.downloadsCancel, id),
  showDownloadInFolder: (id: string) => ipcRenderer.invoke(IPC.downloadsShow, id),
  clearDownloads: () => ipcRenderer.invoke(IPC.downloadsClear),
  onDownloads: (listener: (items: DownloadItem[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: DownloadItem[]) => listener(payload);
    ipcRenderer.on(IPC.downloadsEvent, handler);
    return () => ipcRenderer.removeListener(IPC.downloadsEvent, handler);
  },
  onNotificationSound: (listener: (dataUrl: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, dataUrl: string) => listener(dataUrl);
    ipcRenderer.on(IPC.notificationSound, handler);
    return () => ipcRenderer.removeListener(IPC.notificationSound, handler);
  },
  onNotificationOpen: (listener: (roomId: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, roomId: string) => listener(roomId);
    ipcRenderer.on(IPC.notificationOpen, handler);
    return () => ipcRenderer.removeListener(IPC.notificationOpen, handler);
  },
  getNotificationPreferences: () => ipcRenderer.invoke(IPC.notificationPreferencesGet),
  updateNotificationPreferences: (patch) => ipcRenderer.invoke(IPC.notificationPreferencesUpdate, patch),
  chooseNotificationSound: () => ipcRenderer.invoke(IPC.notificationSoundChoose),
  previewNotificationSound: () => ipcRenderer.invoke(IPC.notificationSoundPreview)
};

const coreMethods: (keyof CoreClient)[] = [
  "connectCore", "disconnectCore", "loadAppData", "updateAppData", "getStatus", "listAgentSkills",
  "setPluginEnabled", "refreshPlugin", "removePlugin",
  "prompt", "deleteConversation", "cancel", "cancelAgent", "configureAgents", "configureHarnesses",
  "refreshHarnessInstallations", "testHarnessConfiguration", "listAgentModels", "getAgentCapabilities",
  "authenticateAgent", "authenticateHarness", "startDeepSeekLogin", "getDeepSeekLoginState", "cancelDeepSeekLogin",
  "startCodexLogin", "getCodexLoginState", "cancelCodexLogin", "getHarnessUsage", "hasDeepSeekUsageApiKey",
  "saveDeepSeekUsageApiKey", "startAttachmentUpload", "writeAttachmentUploadChunk", "finishAttachmentUpload",
  "abortAttachmentUpload", "listWorkspaceDirectory", "createWorkspaceTextFile", "readWorkspaceTextFile",
  "writeWorkspaceTextFile", "startWorkspaceWatch", "stopWorkspaceWatch", "previewWorkspaceFile", "openExternalWorkspaceFile",
  "onCoreEvent",
  "listWorkspaceNotebookKernels", "importWorkspaceMarkdownImage", "previewWorkspaceMarkdownImage",
    "openWorkspaceFile", "openWorkspacePathInExplorer", "saveWorkspaceFileAs", "readWorkspaceFileForChat", "listWorkspaceTodos", "createWorkspaceTodo", "updateWorkspaceTodo", "deleteWorkspaceTodo",
  "startCommunication", "listRemoteConnections", "testRemoteConnection", "saveRemoteConnection",
  "deleteRemoteConnection", "browseRemoteDirectory", "respondPermission", "answerQuestion"
];
const coreClient = Object.fromEntries(coreMethods.map((method) => [method, api[method]])) as unknown as CoreClient;
const desktopMethods = [
  "chooseHarnessExecutable", "chooseHarnessDirectory", "openExternal", "generatedImagePreview",
  "openPluginDirectory", "refreshPlugin",
  "invokePluginAction",
  "previewWorkspaceImage", "openWorkspacePath", "copyGeneratedImage", "setZoomLevel",
  "setTheme", "createTerminal", "writeTerminal", "resizeTerminal", "closeTerminal", "readTerminalClipboard",
  "writeTerminalClipboard", "onTerminalData", "onTerminalExit", "chooseWorkspaceFolders", "listDownloads",
  "cancelDownload", "showDownloadInFolder", "clearDownloads", "onDownloads", "onNotificationSound", "onNotificationOpen",
  "onAppDataFlushRequested", "completeAppDataFlush", "getNotificationPreferences", "updateNotificationPreferences",
  "chooseNotificationSound", "previewNotificationSound"
] as const satisfies readonly (keyof DesktopCapabilities)[];
const desktopMethodsComplete: Exclude<keyof DesktopCapabilities, typeof desktopMethods[number]> extends never ? true : never = true;
void desktopMethodsComplete;
const desktopCapabilities = Object.fromEntries(desktopMethods.map((method) => [method, api[method]])) as DesktopCapabilities;

contextBridge.exposeInMainWorld("core", coreClient);
contextBridge.exposeInMainWorld("vibestudio", desktopCapabilities);
