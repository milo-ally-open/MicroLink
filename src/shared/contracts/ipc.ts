import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentUpdate, RuntimeStatus } from "./agent";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot } from "./harness";
import type { AppLanguage, ApplicationDataCommand, PersistedAppData } from "./application";
import type { AttachmentReference, PromptRequest, StartAttachmentUploadRequest } from "./acp";
import type { CoreEventEnvelope, CoreSnapshot } from "./core";
import type { DownloadItem } from "./downloads";
import type { RemoteConnectionInput, RemoteConnectionProfile, RemoteConnectionTestResult, RemoteDirectoryListing, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceTodo, WorkspaceTodoStatus, WorkspaceWatchTarget } from "./workspace";
import type { TerminalExitEvent, TerminalOutputEvent, TerminalSessionInfo } from "./terminal";
import type { CoreEvent } from "./events";
import type { AgentSkillDescriptor } from "./skills";
import type { DesktopNotificationPreferences, NotificationCategory, NotificationSound } from "./notifications";
import type { PluginCatalogSnapshot } from "./plugins";
export interface DesktopApi {
  connectCore(listener: (event: CoreEventEnvelope) => void): Promise<CoreSnapshot>;
  disconnectCore(): Promise<void>;
  loadAppData(): Promise<PersistedAppData | null>;
  updateAppData(command: ApplicationDataCommand): Promise<PersistedAppData>;
  onAppDataFlushRequested(listener: (requestId: string) => void): () => void;
  completeAppDataFlush(requestId: string): void;
  getStatus(): Promise<RuntimeStatus>;
  listAgentSkills(workspaceId: string, agentIds: AgentId[]): Promise<AgentSkillDescriptor[]>;
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot>;
  refreshPlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  removePlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  openPluginDirectory(pluginId?: string): Promise<void>;
  invokePluginAction(pluginId: string, actionId: string, input: unknown): Promise<unknown>;
  prompt(request: PromptRequest): Promise<{ accepted: true }>;
  deleteConversation(roomId: string): Promise<void>;
  cancel(roomId: string): Promise<{ cancelled: true }>;
  cancelAgent(roomId: string, agentId: AgentId): Promise<{ cancelled: true }>;
  configureAgents(agents: AgentUpdate[]): Promise<AgentConfiguration[]>;
  configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  refreshHarnessInstallations(harnesses?: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  /** Launches a (possibly unsaved) Harness and completes an ACP handshake. */
  testHarnessConfiguration(harness: HarnessConfiguration): Promise<HarnessProbeReport>;
  /** Native file picker for the Harness launch command. */
  chooseHarnessExecutable(): Promise<string | null>;
  /** Native folder picker for the Harness working directory. */
  chooseHarnessDirectory(): Promise<string | null>;
  listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog>;
  getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport>;
  authenticateAgent(agentId: AgentId): Promise<void>;
  /** Starts the Harness-level sign-in; OAuth state belongs to the Harness home. */
  authenticateHarness(harnessId: HarnessId): Promise<void>;
  /** Opens dsh's own DeepSeek sign-in page through a temporary web profile. */
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult>;
  getDeepSeekLoginState(harnessId: HarnessId): Promise<DeepSeekLoginState>;
  cancelDeepSeekLogin(harnessId: HarnessId): Promise<void>;
  /** Starts a fresh Codex device-code login. */
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult>;
  getCodexLoginState(harnessId: HarnessId): Promise<CodexLoginState>;
  cancelCodexLogin(harnessId: HarnessId): Promise<void>;
  getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot>;
  hasDeepSeekUsageApiKey(): Promise<boolean>;
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string>;
  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): Promise<void>;
  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference>;
  abortAttachmentUpload(uploadId: string): Promise<void>;
  generatedImagePreview(path: string): Promise<string | null>;
  previewWorkspaceImage(path: string): Promise<string | null>;
  openWorkspacePath(path: string): Promise<void>;
  listWorkspaceDirectory(workspaceId: string, folderIndex: number, relativePath?: string): Promise<WorkspaceFileEntry[]>;
  createWorkspaceTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry>;
  readWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal?: boolean): Promise<{ modifiedAt: number; revision: string }>;
  startWorkspaceWatch(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[]): Promise<void>;
  stopWorkspaceWatch(subscriptionId: string): Promise<void>;
  onCoreEvent(listener: (event: CoreEvent) => void): () => void;
  previewWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview>;
  openExternalWorkspaceFile(filePath: string): Promise<import("./workspace").ExternalWorkspaceFileOpen>;
  listWorkspaceNotebookKernels(): Promise<WorkspaceNotebookKernel[]>;
  importWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }>;
  previewWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null>;
  openWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
    openWorkspacePathInExplorer(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
    saveWorkspaceFileAs(workspaceId: string, folderIndex: number, relativePath: string): Promise<boolean>;
    readWorkspaceFileForChat(workspaceId: string, folderIndex: number, relativePath: string): Promise<import("./workspace").WorkspaceFileAttachmentData>;
  listWorkspaceTodos(workspaceId: string): Promise<WorkspaceTodo[]>;
  createWorkspaceTodo(workspaceId: string, title: string, description?: string): Promise<WorkspaceTodo>;
  updateWorkspaceTodo(workspaceId: string, todoId: string, patch: { title?: string; description?: string; status?: WorkspaceTodoStatus }): Promise<WorkspaceTodo>;
  deleteWorkspaceTodo(workspaceId: string, todoId: string): Promise<WorkspaceTodo>;
  copyGeneratedImage(path: string): Promise<void>;
  startCommunication(): Promise<RuntimeStatus["communicationMcp"]>;
  setZoomLevel(level: number): void;
  /** Keeps the native window frame (title bar) in step with the shell theme. */
  setTheme(theme: "light" | "dark"): void;
  createTerminal(sessionId: string, cwd?: string): Promise<TerminalSessionInfo>;
  writeTerminal(sessionId: string, data: string): Promise<void>;
  resizeTerminal(sessionId: string, columns: number, rows: number): Promise<void>;
  closeTerminal(sessionId: string): Promise<void>;
  readTerminalClipboard(): Promise<string>;
  writeTerminalClipboard(text: string): Promise<void>;
  onTerminalData(listener: (event: TerminalOutputEvent) => void): () => void;
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void;
  chooseWorkspaceFolders(): Promise<string[] | null>;
  listRemoteConnections(): Promise<RemoteConnectionProfile[]>;
  testRemoteConnection(input: RemoteConnectionInput, trustedFingerprint?: string): Promise<RemoteConnectionTestResult>;
  saveRemoteConnection(input: RemoteConnectionInput, trustedFingerprint: string): Promise<RemoteConnectionProfile>;
  deleteRemoteConnection(connectionId: string): Promise<void>;
  browseRemoteDirectory(connectionId: string, remotePath: string): Promise<RemoteDirectoryListing>;
  listDownloads(): Promise<DownloadItem[]>;
  cancelDownload(id: string): Promise<void>;
  showDownloadInFolder(id: string): Promise<string | null>;
  clearDownloads(): Promise<void>;
  onDownloads(listener: (items: DownloadItem[]) => void): () => void;
  onNotificationSound(listener: (dataUrl: string) => void): () => void;
  onNotificationOpen(listener: (roomId: string) => void): () => void;
  getNotificationPreferences(): Promise<DesktopNotificationPreferences>;
  updateNotificationPreferences(patch: { enabled?: Partial<Record<NotificationCategory, boolean>>; sound?: NotificationSound }): Promise<DesktopNotificationPreferences>;
  chooseNotificationSound(): Promise<DesktopNotificationPreferences | null>;
  previewNotificationSound(): Promise<void>;
  respondPermission(approvalId: string, optionId: string): Promise<void>;
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): Promise<void>;
}

declare global {
  interface Window {
    core: CoreClient;
    vibestudio: DesktopCapabilities;
  }
}

/** Transport-neutral business API exposed by a Core host. Keep this contract independent of DesktopApi. */
export interface CoreClient {
  connectCore(listener: (event: CoreEventEnvelope) => void): Promise<CoreSnapshot>;
  disconnectCore(): Promise<void>;
  onCoreEvent(listener: (event: CoreEvent) => void): () => void;
  loadAppData(): Promise<PersistedAppData | null>;
  updateAppData(command: ApplicationDataCommand): Promise<PersistedAppData>;
  getStatus(): Promise<RuntimeStatus>;
  listAgentSkills(workspaceId: string, agentIds: AgentId[]): Promise<AgentSkillDescriptor[]>;
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot>;
  refreshPlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  removePlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  prompt(request: PromptRequest): Promise<{ accepted: true }>;
  deleteConversation(roomId: string): Promise<void>;
  cancel(roomId: string): Promise<{ cancelled: true }>;
  cancelAgent(roomId: string, agentId: AgentId): Promise<{ cancelled: true }>;
  configureAgents(agents: AgentUpdate[]): Promise<AgentConfiguration[]>;
  configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  refreshHarnessInstallations(harnesses?: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  testHarnessConfiguration(harness: HarnessConfiguration): Promise<HarnessProbeReport>;
  listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog>;
  getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport>;
  authenticateAgent(agentId: AgentId): Promise<void>;
  authenticateHarness(harnessId: HarnessId): Promise<void>;
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult>;
  getDeepSeekLoginState(harnessId: HarnessId): Promise<DeepSeekLoginState>;
  cancelDeepSeekLogin(harnessId: HarnessId): Promise<void>;
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult>;
  getCodexLoginState(harnessId: HarnessId): Promise<CodexLoginState>;
  cancelCodexLogin(harnessId: HarnessId): Promise<void>;
  getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot>;
  hasDeepSeekUsageApiKey(): Promise<boolean>;
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void>;
  startAttachmentUpload(request: StartAttachmentUploadRequest): Promise<string>;
  writeAttachmentUploadChunk(uploadId: string, index: number, chunk: Uint8Array): Promise<void>;
  finishAttachmentUpload(uploadId: string): Promise<AttachmentReference>;
  abortAttachmentUpload(uploadId: string): Promise<void>;
  listWorkspaceDirectory(workspaceId: string, folderIndex: number, relativePath?: string): Promise<WorkspaceFileEntry[]>;
  createWorkspaceTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry>;
  readWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal?: boolean): Promise<{ modifiedAt: number; revision: string }>;
  startWorkspaceWatch(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[]): Promise<void>;
  stopWorkspaceWatch(subscriptionId: string): Promise<void>;
  previewWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview>;
  openExternalWorkspaceFile(filePath: string): Promise<import("./workspace").ExternalWorkspaceFileOpen>;
  listWorkspaceNotebookKernels(): Promise<WorkspaceNotebookKernel[]>;
  importWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }>;
  previewWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null>;
  openWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
  openWorkspacePathInExplorer(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
  saveWorkspaceFileAs(workspaceId: string, folderIndex: number, relativePath: string): Promise<boolean>;
  readWorkspaceFileForChat(workspaceId: string, folderIndex: number, relativePath: string): Promise<import("./workspace").WorkspaceFileAttachmentData>;
  listWorkspaceTodos(workspaceId: string): Promise<WorkspaceTodo[]>;
  createWorkspaceTodo(workspaceId: string, title: string, description?: string): Promise<WorkspaceTodo>;
  updateWorkspaceTodo(workspaceId: string, todoId: string, patch: { title?: string; description?: string; status?: WorkspaceTodoStatus }): Promise<WorkspaceTodo>;
  deleteWorkspaceTodo(workspaceId: string, todoId: string): Promise<void>;
  startCommunication(): Promise<RuntimeStatus["communicationMcp"]>;
  listRemoteConnections(): Promise<RemoteConnectionProfile[]>;
  testRemoteConnection(input: RemoteConnectionInput, trustedFingerprint?: string): Promise<RemoteConnectionTestResult>;
  saveRemoteConnection(input: RemoteConnectionInput, trustedFingerprint: string): Promise<RemoteConnectionProfile>;
  deleteRemoteConnection(connectionId: string): Promise<void>;
  browseRemoteDirectory(connectionId: string, remotePath: string): Promise<RemoteDirectoryListing>;
  respondPermission(approvalId: string, optionId: string): Promise<void>;
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): Promise<void>;
}

/** Electron-only OS and window capabilities; never needed by another Core client. */
export type DesktopCapabilities = Pick<DesktopApi,
  | "chooseHarnessExecutable"
  | "chooseHarnessDirectory"
  | "openExternal"
  | "openPluginDirectory"
  | "refreshPlugin"
  | "invokePluginAction"
  | "generatedImagePreview"
  | "previewWorkspaceImage"
  | "openWorkspacePath"
  | "copyGeneratedImage"
  | "setZoomLevel"
  | "setTheme"
  | "createTerminal"
  | "writeTerminal"
  | "resizeTerminal"
  | "closeTerminal"
  | "readTerminalClipboard"
  | "writeTerminalClipboard"
  | "onTerminalData"
  | "onTerminalExit"
  | "chooseWorkspaceFolders"
  | "listDownloads"
  | "cancelDownload"
  | "showDownloadInFolder"
  | "clearDownloads"
  | "onDownloads"
  | "onNotificationSound"
  | "onNotificationOpen"
  | "onAppDataFlushRequested"
  | "completeAppDataFlush"
  | "getNotificationPreferences"
  | "updateNotificationPreferences"
  | "chooseNotificationSound"
  | "previewNotificationSound"
>;
