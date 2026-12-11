import type { WorkspaceTodo, WorkspaceTodoStatus } from "./types";
import type { TerminalSessionInfo } from "./contracts/terminal";
import type { RemoteConnectionInput, RemoteConnectionProfile, RemoteConnectionTestResult, RemoteDirectoryListing } from "./contracts/workspace";

export const IPC = {
  loadAppData: "app-data:load",
  appDataCommand: "app-data:command",
  appDataFlushRequest: "app-data:flush-request",
  appDataFlushComplete: "app-data:flush-complete",
  status: "runtime:status",
  agentSkills: "runtime:agent-skills",
  pluginEnabled: "plugins:set-enabled",
  pluginRefresh: "plugins:refresh",
  pluginRemove: "plugins:remove",
  pluginDirectoryOpen: "plugins:open-directory",
  pluginAction: "plugins:invoke-action",
  prompt: "runtime:prompt",
  deleteConversation: "runtime:delete-conversation",
  cancel: "runtime:cancel",
  cancelAgent: "runtime:cancel-agent",
  configureAgents: "settings:agents",
  configureHarnesses: "settings:harnesses",
  refreshHarnessInstallations: "settings:harness-installations-refresh",
  testHarnessConfiguration: "settings:harness-test",
  chooseHarnessExecutable: "settings:choose-harness-executable",
  chooseHarnessDirectory: "settings:choose-harness-directory",
  listAgentModels: "settings:agent-models",
  agentCapabilities: "settings:agent-capabilities",
  authenticateAgent: "settings:agent-authenticate",
  authenticateHarness: "settings:harness-authenticate",
  deepseekLoginStart: "settings:deepseek-login-start",
  deepseekLoginState: "settings:deepseek-login-state",
  deepseekLoginCancel: "settings:deepseek-login-cancel",
  codexLoginStart: "settings:codex-login-start",
  codexLoginState: "settings:codex-login-state",
  codexLoginCancel: "settings:codex-login-cancel",
  harnessUsage: "settings:harness-usage",
  deepSeekUsageApiKeyStatus: "settings:deepseek-usage-api-key-status",
  saveDeepSeekUsageApiKey: "settings:deepseek-usage-api-key",
  openExternal: "runtime:open-external",
  startAttachmentUpload: "runtime:attachment-upload-start",
  writeAttachmentUploadChunk: "runtime:attachment-upload-chunk",
  finishAttachmentUpload: "runtime:attachment-upload-finish",
  abortAttachmentUpload: "runtime:attachment-upload-abort",
  generatedImagePreview: "runtime:generated-image-preview",
  workspaceImagePreview: "runtime:workspace-image-preview",
  openWorkspacePath: "runtime:open-workspace-path",
  workspaceFilesList: "workspace-files:list",
  workspaceTextCreate: "workspace-files:create-text",
  workspaceTextRead: "workspace-files:read-text",
  workspaceTextWrite: "workspace-files:write-text",
  workspaceFilePreview: "workspace-files:preview",
  workspaceExternalFileOpen: "workspace-files:open-external-file",
  workspaceWatchStart: "workspace-files:watch-start",
  workspaceWatchStop: "workspace-files:watch-stop",
  workspaceNotebookKernels: "workspace-files:notebook-kernels",
  workspaceMarkdownImageImport: "workspace-files:markdown-image-import",
  workspaceMarkdownImagePreview: "workspace-files:markdown-image-preview",
  workspaceFileOpen: "workspace-files:open",
    workspacePathExplorer: "workspace-files:open-in-explorer",
    workspaceFileSaveAs: "workspace-files:save-as",
    workspaceFileChatRead: "workspace-files:read-for-chat",
  workspaceTodosList: "workspace-todos:list",
  workspaceTodoCreate: "workspace-todos:create",
  workspaceTodoUpdate: "workspace-todos:update",
  workspaceTodoDelete: "workspace-todos:delete",
  terminalCreate: "terminal:create",
  terminalWrite: "terminal:write",
  terminalResize: "terminal:resize",
  terminalClose: "terminal:close",
  terminalClipboardRead: "terminal:clipboard-read",
  terminalClipboardWrite: "terminal:clipboard-write",
  terminalData: "terminal:data",
  terminalExit: "terminal:exit",
  copyGeneratedImage: "runtime:copy-generated-image",
  startCommunication: "runtime:start-communication",
  chooseWorkspaceFolders: "workspace:choose-folders",
  remoteConnectionsList: "workspace:remote-connections-list",
  remoteConnectionTest: "workspace:remote-connection-test",
  remoteConnectionSave: "workspace:remote-connection-save",
  remoteConnectionDelete: "workspace:remote-connection-delete",
  remoteDirectoryBrowse: "workspace:remote-directory-browse",
  respondPermission: "permission:respond",
  answerQuestion: "question:answer",
  setTheme: "window:set-theme",
  downloadsList: "downloads:list",
  downloadsCancel: "downloads:cancel",
  downloadsShow: "downloads:show",
  downloadsClear: "downloads:clear",
  downloadsEvent: "downloads:event",
  coreConnect: "core:connect",
  coreDisconnect: "core:disconnect",
  coreEvent: "core:event",
  notificationSound: "notifications:play-sound",
  notificationOpen: "notifications:open-room",
  notificationPreferencesGet: "notifications:preferences-get",
  notificationPreferencesUpdate: "notifications:preferences-update",
  notificationSoundChoose: "notifications:sound-choose",
  notificationSoundPreview: "notifications:sound-preview"
} as const;

/** Compile-time IPC request/result contracts for the workspace todo vertical slice. */
export interface IpcContract {
  [IPC.remoteConnectionsList]: { args: []; result: RemoteConnectionProfile[] };
  [IPC.remoteConnectionTest]: { args: [input: RemoteConnectionInput, trustedFingerprint?: string]; result: RemoteConnectionTestResult };
  [IPC.remoteConnectionSave]: { args: [input: RemoteConnectionInput, trustedFingerprint: string]; result: RemoteConnectionProfile };
  [IPC.remoteConnectionDelete]: { args: [connectionId: string]; result: void };
  [IPC.remoteDirectoryBrowse]: { args: [connectionId: string, remotePath: string]; result: RemoteDirectoryListing };
  [IPC.pluginEnabled]: { args: [pluginId: string, enabled: boolean]; result: import("./contracts/plugins").PluginCatalogSnapshot };
  [IPC.pluginRefresh]: { args: [pluginId: string]; result: import("./contracts/plugins").PluginCatalogSnapshot };
  [IPC.pluginRemove]: { args: [pluginId: string]; result: import("./contracts/plugins").PluginCatalogSnapshot };
  [IPC.pluginDirectoryOpen]: { args: [pluginId?: string]; result: void };
  [IPC.pluginAction]: { args: [pluginId: string, actionId: string, input: unknown]; result: unknown };
  [IPC.terminalCreate]: { args: [sessionId: string, cwd?: string]; result: TerminalSessionInfo };
  [IPC.terminalWrite]: { args: [sessionId: string, data: string]; result: void };
  [IPC.terminalResize]: { args: [sessionId: string, columns: number, rows: number]; result: void };
  [IPC.terminalClose]: { args: [sessionId: string]; result: void };
  [IPC.terminalClipboardRead]: { args: []; result: string };
  [IPC.terminalClipboardWrite]: { args: [text: string]; result: void };
  [IPC.workspaceTodosList]: { args: [workspaceId: string]; result: WorkspaceTodo[] };
  [IPC.workspaceTodoCreate]: { args: [workspaceId: string, title: string, description?: string]; result: WorkspaceTodo };
  [IPC.workspaceTodoUpdate]: { args: [workspaceId: string, todoId: string, patch: { title?: string; description?: string; status?: WorkspaceTodoStatus }]; result: WorkspaceTodo };
  [IPC.workspaceTodoDelete]: { args: [workspaceId: string, todoId: string]; result: WorkspaceTodo };
}
