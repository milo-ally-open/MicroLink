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
  respondElicitation: (requestId: string, action: "accept" | "decline" | "cancel", content?: Record<string, unknown>) => ipcRenderer.invoke(IPC.respondElicitation, requestId, action, content),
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
