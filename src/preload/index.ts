import { contextBridge, ipcRenderer, webFrame } from "electron";
import { IPC } from "../shared/ipc";
import type { AcpEvent, AgentId, AgentUpdate, DesktopApi, DownloadItem, HarnessConfiguration, HarnessId, PersistedAppData, PromptRequest, StartAttachmentUploadRequest } from "../shared/types";

const api: DesktopApi = {
  loadAppData: () => ipcRenderer.invoke(IPC.loadAppData),
  saveAppData: (data: PersistedAppData) => ipcRenderer.invoke(IPC.saveAppData, data),
  getStatus: () => ipcRenderer.invoke(IPC.status),
  getExtensionInventory: () => ipcRenderer.invoke(IPC.extensionInventory),
  prompt: (request: PromptRequest) => ipcRenderer.invoke(IPC.prompt, request),
  deleteConversation: (roomId: string) => ipcRenderer.invoke(IPC.deleteConversation, roomId),
  cancel: (roomId: string) => ipcRenderer.invoke(IPC.cancel, roomId),
  cancelAgent: (roomId: string, agentId: AgentId) => ipcRenderer.invoke(IPC.cancelAgent, roomId, agentId),
  configureAgents: (agents: AgentUpdate[]) => ipcRenderer.invoke(IPC.configureAgents, agents),
  configureHarnesses: (harnesses: HarnessConfiguration[]) => ipcRenderer.invoke(IPC.configureHarnesses, harnesses),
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
  startWorkspaceWatch: (workspaceId: string, subscriptionId: string, targets: import("../shared/types").WorkspaceWatchTarget[]) => ipcRenderer.invoke(IPC.workspaceWatchStart, workspaceId, subscriptionId, targets),
  stopWorkspaceWatch: (subscriptionId: string) => ipcRenderer.invoke(IPC.workspaceWatchStop, subscriptionId),
  onWorkspaceFileChange: (listener: (subscriptionId: string, change: import("../shared/types").WorkspaceFileChange) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, subscriptionId: string, change: import("../shared/types").WorkspaceFileChange) => listener(subscriptionId, change);
    ipcRenderer.on(IPC.workspaceFileChanged, handler);
    return () => ipcRenderer.removeListener(IPC.workspaceFileChanged, handler);
  },
  previewWorkspaceFile: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFilePreview, workspaceId, folderIndex, relativePath),
  listWorkspaceNotebookKernels: () => ipcRenderer.invoke(IPC.workspaceNotebookKernels),
  importWorkspaceMarkdownImage: (workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array) => ipcRenderer.invoke(IPC.workspaceMarkdownImageImport, workspaceId, folderIndex, markdownPath, fileName, content),
  previewWorkspaceMarkdownImage: (workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string) => ipcRenderer.invoke(IPC.workspaceMarkdownImagePreview, workspaceId, folderIndex, markdownPath, imageSource),
  openWorkspaceFile: (workspaceId: string, folderIndex: number, relativePath: string) => ipcRenderer.invoke(IPC.workspaceFileOpen, workspaceId, folderIndex, relativePath),
  copyGeneratedImage: (path: string) => ipcRenderer.invoke(IPC.copyGeneratedImage, path),
  startCommunication: () => ipcRenderer.invoke(IPC.startCommunication),
  setZoomLevel: (level: number) => {
    if (Number.isFinite(level)) webFrame.setZoomLevel(Math.max(-5, Math.min(5, level)));
  },
  setTheme: (theme: "light" | "dark") => {
    if (theme === "light" || theme === "dark") ipcRenderer.send(IPC.setTheme, theme);
  },
  chooseWorkspaceFolders: () => ipcRenderer.invoke(IPC.chooseWorkspaceFolders),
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
  onEvent: (listener: (event: AcpEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: AcpEvent) => listener(payload);
    ipcRenderer.on(IPC.event, handler);
    return () => ipcRenderer.removeListener(IPC.event, handler);
  }
};

contextBridge.exposeInMainWorld("microlink", api);
