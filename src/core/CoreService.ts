import type { CoreEvent } from "../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../shared/contracts/core";
import type { ApplicationDataCommand, PersistedAppData } from "../shared/contracts/application";
import type { AgentCommunicationRuntimePort } from "./application/ports/AgentCommunicationRuntimePort";
import type { AgentSessionPort } from "./application/ports/AgentSessionPort";
import type { AttachmentTransferPort } from "./application/ports/AttachmentTransferPort";
import type { HarnessAdministrationPort } from "./application/ports/HarnessAdministrationPort";
import type { CorePort } from "./application/ports/CorePort";
import type { UserQuestionPort } from "./application/ports/UserQuestionPort";
import type { ApplicationDataPort } from "./application/ports/ApplicationDataPort";
import type { WorkspaceTodo, WorkspaceTodoStatus, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceWatchTarget } from "../shared/contracts/workspace";
import type { RemoteWorkspacePort } from "./application/ports/RemoteWorkspacePort";
import type { WorkspaceTodoPort } from "./application/ports/WorkspaceTodoPort";
import type { WorkspaceFilePort } from "./application/ports/WorkspaceFilePort";
import type { PermissionRequestPort } from "./application/ports/PermissionRequestPort";
import type { McpToolApplicationService, McpToolRegistration } from "./application/mcp/McpToolApplicationService";
import type { WorkspaceMcpToolId } from "../shared/workspaceMcpTools";
import type { PluginCatalogSnapshot } from "../shared/contracts/plugins";
import type { PluginCatalogPort } from "./application/ports/PluginCatalogPort";

export interface CoreApplicationServices {
  workspaceTodos: WorkspaceTodoPort;
  remoteWorkspace: RemoteWorkspacePort;
  workspaceFiles: WorkspaceFilePort;
  permissions: PermissionRequestPort;
  mcpTools: McpToolApplicationService;
  plugins?: PluginCatalogPort;
}

export interface CoreRuntimePorts {
  sessions: AgentSessionPort;
  harnessAdministration: HarnessAdministrationPort;
  attachments: AttachmentTransferPort;
  communication: AgentCommunicationRuntimePort;
}

/** Transport-neutral application facade. Electron, a future mobile transport, or tests can host it. */
export class CoreService implements CorePort {
  private sequence = 0;
  private readonly listeners = new Set<(envelope: CoreEventEnvelope) => void>();
  private readonly sessions: AgentSessionPort;
  private readonly harnessAdministration: HarnessAdministrationPort;
  private readonly attachments: AttachmentTransferPort;
  private readonly communication: AgentCommunicationRuntimePort;
  private readonly applicationData: ApplicationDataPort;
  private readonly questions: UserQuestionPort;
  private readonly workspaceTodos: WorkspaceTodoPort;
  private readonly remoteWorkspace: RemoteWorkspacePort;
  private readonly workspaceFiles: WorkspaceFilePort;
  private readonly permissions: PermissionRequestPort;
  private readonly mcpTools: McpToolApplicationService;
  private readonly plugins?: PluginCatalogPort;
  private readonly stopPluginSubscription?: () => void;

  constructor(
    runtimePorts: CoreRuntimePorts,
    applicationData: ApplicationDataPort,
    questions: UserQuestionPort,
    applicationServices: CoreApplicationServices
  ) {
    this.sessions = runtimePorts.sessions;
    this.harnessAdministration = runtimePorts.harnessAdministration;
    this.attachments = runtimePorts.attachments;
    this.communication = runtimePorts.communication;
    this.applicationData = applicationData;
    this.questions = questions;
    this.workspaceTodos = applicationServices.workspaceTodos;
    this.remoteWorkspace = applicationServices.remoteWorkspace;
    this.workspaceFiles = applicationServices.workspaceFiles;
    this.permissions = applicationServices.permissions;
    this.mcpTools = applicationServices.mcpTools;
    this.plugins = applicationServices.plugins;
    this.stopPluginSubscription = this.plugins?.subscribe((catalog) => this.publish({ type: "plugin_catalog_changed", catalog }));
  }

  publish(event: CoreEvent): void {
    const envelope = { sequence: ++this.sequence, event };
    for (const listener of this.listeners) {
      try { listener(envelope); }
      catch (error) { console.error("Core event subscriber failed:", error); }
    }
  }

  subscribe(listener: (envelope: CoreEventEnvelope) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  loadApplicationData(): PersistedAppData | null {
    return this.applicationData.load();
  }

  updateApplicationData(command: ApplicationDataCommand): PersistedAppData {
    const data = this.applicationData.execute(command);
    if (command.type !== "initialize") this.publish({ type: "application_data_changed", command });
    return data;
  }

  listWorkspaceTodos(workspaceId: string): WorkspaceTodo[] { return this.workspaceTodos.list(workspaceId); }
  createWorkspaceTodo(input: { workspaceId: string; title: string; description?: string; actorId: string }): WorkspaceTodo { return this.workspaceTodos.create(input); }
  updateWorkspaceTodo(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo { return this.workspaceTodos.update(input); }
  deleteWorkspaceTodo(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo { return this.workspaceTodos.delete(workspaceId, todoId, actorId); }

  listRemoteConnections(): ReturnType<RemoteWorkspacePort["listConnections"]> { return this.remoteWorkspace.listConnections(); }
  testRemoteConnection(...args: Parameters<RemoteWorkspacePort["testConnection"]>): ReturnType<RemoteWorkspacePort["testConnection"]> { return this.remoteWorkspace.testConnection(...args); }
  saveRemoteConnection(...args: Parameters<RemoteWorkspacePort["saveConnection"]>): ReturnType<RemoteWorkspacePort["saveConnection"]> { return this.remoteWorkspace.saveConnection(...args); }
  deleteRemoteConnection(...args: Parameters<RemoteWorkspacePort["deleteConnection"]>): ReturnType<RemoteWorkspacePort["deleteConnection"]> { return this.remoteWorkspace.deleteConnection(...args); }
  browseRemoteDirectory(...args: Parameters<RemoteWorkspacePort["browseDirectory"]>): ReturnType<RemoteWorkspacePort["browseDirectory"]> { return this.remoteWorkspace.browseDirectory(...args); }

  listWorkspaceDirectory(workspaceId: string, folderIndex: number, relativePath?: string) { return this.workspaceFiles.listDirectory(workspaceId, folderIndex, relativePath); }
  watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[]) {
    return this.workspaceFiles.watchWorkspace(workspaceId, subscriptionId, targets, (change) => {
      this.publish({ type: "workspace_file_changed", subscriptionId, change });
    });
  }
  createWorkspaceTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry> { return this.workspaceFiles.createTextFile(workspaceId, folderIndex, relativeDirectory, fileName); }
  readWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string) { return this.workspaceFiles.readTextFile(workspaceId, folderIndex, relativePath); }
  writeWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false) { return this.workspaceFiles.writeTextFile(workspaceId, folderIndex, relativePath, content, expectedRevision, overwriteExternal); }
  previewWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview> { return this.workspaceFiles.previewFile(workspaceId, folderIndex, relativePath); }
  openExternalWorkspaceFile(filePath: string) { return this.workspaceFiles.openExternalFile(filePath); }
  listWorkspaceNotebookKernels(): Promise<WorkspaceNotebookKernel[]> { return this.workspaceFiles.listNotebookKernels(); }
  importWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array) { return this.workspaceFiles.importMarkdownImage(workspaceId, folderIndex, markdownPath, fileName, content); }
  previewWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null> { return this.workspaceFiles.previewMarkdownImage(workspaceId, folderIndex, markdownPath, imageSource); }
  openWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void> { return this.workspaceFiles.openFile(workspaceId, folderIndex, relativePath); }
  openWorkspacePathInExplorer(workspaceId: string, folderIndex: number, relativePath: string): Promise<void> { return this.workspaceFiles.openInFileExplorer(workspaceId, folderIndex, relativePath); }
  saveWorkspaceFileAs(workspaceId: string, folderIndex: number, relativePath: string): Promise<boolean> { return this.workspaceFiles.saveFileAs(workspaceId, folderIndex, relativePath); }
  readWorkspaceFileForChat(workspaceId: string, folderIndex: number, relativePath: string) { return this.workspaceFiles.readFileForChat(workspaceId, folderIndex, relativePath); }

  getStatus(): ReturnType<AgentSessionPort["getStatus"]> { return this.sessions.getStatus(); }
  getPluginCatalog(): PluginCatalogSnapshot { return this.plugins?.getSnapshot() ?? { revision: 0, plugins: [] }; }
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot> {
    if (!this.plugins) return Promise.reject(new Error("Plugin catalog is unavailable."));
    return this.plugins.setEnabled(pluginId, enabled);
  }
  refreshPlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (!this.plugins) return Promise.reject(new Error("Plugin catalog is unavailable."));
    return this.plugins.refreshPlugin(pluginId);
  }
  removePlugin(pluginId: string): Promise<PluginCatalogSnapshot> {
    if (!this.plugins) return Promise.reject(new Error("Plugin catalog is unavailable."));
    return this.plugins.removePlugin(pluginId);
  }
  getPluginDirectory(): string { return this.plugins?.getDirectory() ?? ""; }
  getPendingPermissions(): ReturnType<PermissionRequestPort["getPendingRequests"]> { return this.permissions.getPendingRequests(); }
  listAgentSkills(...args: Parameters<AgentSessionPort["listAgentSkills"]>): ReturnType<AgentSessionPort["listAgentSkills"]> { return this.sessions.listAgentSkills(...args); }
  prompt(...args: Parameters<AgentSessionPort["prompt"]>): ReturnType<AgentSessionPort["prompt"]> { return this.sessions.prompt(...args); }
  deleteConversation(...args: Parameters<AgentSessionPort["deleteConversation"]>): ReturnType<AgentSessionPort["deleteConversation"]> { return this.sessions.deleteConversation(...args); }
  cancel(...args: Parameters<AgentSessionPort["cancel"]>): ReturnType<AgentSessionPort["cancel"]> { return this.sessions.cancel(...args); }
  cancelAgent(...args: Parameters<AgentSessionPort["cancelAgent"]>): ReturnType<AgentSessionPort["cancelAgent"]> { return this.sessions.cancelAgent(...args); }
  configureAgents(...args: Parameters<HarnessAdministrationPort["configureAgents"]>): ReturnType<HarnessAdministrationPort["configureAgents"]> { return this.harnessAdministration.configureAgents(...args); }
  configureHarnesses(...args: Parameters<HarnessAdministrationPort["configureHarnesses"]>): ReturnType<HarnessAdministrationPort["configureHarnesses"]> { return this.harnessAdministration.configureHarnesses(...args); }
  refreshHarnessInstallations(...args: Parameters<HarnessAdministrationPort["refreshHarnessInstallations"]>): ReturnType<HarnessAdministrationPort["refreshHarnessInstallations"]> { return this.harnessAdministration.refreshHarnessInstallations(...args); }
  testHarnessConfiguration(...args: Parameters<HarnessAdministrationPort["testHarnessConfiguration"]>): ReturnType<HarnessAdministrationPort["testHarnessConfiguration"]> { return this.harnessAdministration.testHarnessConfiguration(...args); }
  listAgentModels(...args: Parameters<HarnessAdministrationPort["listAgentModels"]>): ReturnType<HarnessAdministrationPort["listAgentModels"]> { return this.harnessAdministration.listAgentModels(...args); }
  getAgentCapabilities(...args: Parameters<HarnessAdministrationPort["getAgentCapabilities"]>): ReturnType<HarnessAdministrationPort["getAgentCapabilities"]> { return this.harnessAdministration.getAgentCapabilities(...args); }
  authenticateAgent(...args: Parameters<HarnessAdministrationPort["authenticateAgent"]>): ReturnType<HarnessAdministrationPort["authenticateAgent"]> { return this.harnessAdministration.authenticateAgent(...args); }
  authenticateHarness(...args: Parameters<HarnessAdministrationPort["authenticateHarness"]>): ReturnType<HarnessAdministrationPort["authenticateHarness"]> { return this.harnessAdministration.authenticateHarness(...args); }
  startDeepSeekLogin(...args: Parameters<HarnessAdministrationPort["startDeepSeekLogin"]>): ReturnType<HarnessAdministrationPort["startDeepSeekLogin"]> { return this.harnessAdministration.startDeepSeekLogin(...args); }
  getDeepSeekLoginState(...args: Parameters<HarnessAdministrationPort["getDeepSeekLoginState"]>): ReturnType<HarnessAdministrationPort["getDeepSeekLoginState"]> { return this.harnessAdministration.getDeepSeekLoginState(...args); }
  cancelDeepSeekLogin(...args: Parameters<HarnessAdministrationPort["cancelDeepSeekLogin"]>): ReturnType<HarnessAdministrationPort["cancelDeepSeekLogin"]> { return this.harnessAdministration.cancelDeepSeekLogin(...args); }
  startCodexLogin(...args: Parameters<HarnessAdministrationPort["startCodexLogin"]>): ReturnType<HarnessAdministrationPort["startCodexLogin"]> { return this.harnessAdministration.startCodexLogin(...args); }
  getCodexLoginState(...args: Parameters<HarnessAdministrationPort["getCodexLoginState"]>): ReturnType<HarnessAdministrationPort["getCodexLoginState"]> { return this.harnessAdministration.getCodexLoginState(...args); }
  cancelCodexLogin(...args: Parameters<HarnessAdministrationPort["cancelCodexLogin"]>): ReturnType<HarnessAdministrationPort["cancelCodexLogin"]> { return this.harnessAdministration.cancelCodexLogin(...args); }
  getHarnessUsage(...args: Parameters<HarnessAdministrationPort["getHarnessUsage"]>): ReturnType<HarnessAdministrationPort["getHarnessUsage"]> { return this.harnessAdministration.getHarnessUsage(...args); }
  hasDeepSeekUsageApiKey(): ReturnType<HarnessAdministrationPort["hasDeepSeekUsageApiKey"]> { return this.harnessAdministration.hasDeepSeekUsageApiKey(); }
  saveDeepSeekUsageApiKey(...args: Parameters<HarnessAdministrationPort["saveDeepSeekUsageApiKey"]>): ReturnType<HarnessAdministrationPort["saveDeepSeekUsageApiKey"]> { return this.harnessAdministration.saveDeepSeekUsageApiKey(...args); }
  startAttachmentUpload(...args: Parameters<AttachmentTransferPort["startAttachmentUpload"]>): ReturnType<AttachmentTransferPort["startAttachmentUpload"]> { return this.attachments.startAttachmentUpload(...args); }
  writeAttachmentUploadChunk(...args: Parameters<AttachmentTransferPort["writeAttachmentUploadChunk"]>): ReturnType<AttachmentTransferPort["writeAttachmentUploadChunk"]> { return this.attachments.writeAttachmentUploadChunk(...args); }
  finishAttachmentUpload(...args: Parameters<AttachmentTransferPort["finishAttachmentUpload"]>): ReturnType<AttachmentTransferPort["finishAttachmentUpload"]> { return this.attachments.finishAttachmentUpload(...args); }
  abortAttachmentUpload(...args: Parameters<AttachmentTransferPort["abortAttachmentUpload"]>): ReturnType<AttachmentTransferPort["abortAttachmentUpload"]> { return this.attachments.abortAttachmentUpload(...args); }
  startCommunication(): ReturnType<AgentCommunicationRuntimePort["startCommunication"]> { return this.communication.startCommunication(); }
  invokeMcpTool(registration: McpToolRegistration, toolId: WorkspaceMcpToolId, input: Record<string, unknown>): Promise<Record<string, unknown>> { return this.mcpTools.invoke(registration, toolId, input); }
  answerPermission(...args: Parameters<PermissionRequestPort["answer"]>): ReturnType<PermissionRequestPort["answer"]> {
    return this.permissions.answer(...args);
  }
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): void { this.questions.answer(questionId, action, answer); }

  dispose(): void {
    this.stopPluginSubscription?.();
    this.permissions.cancelAll();
    this.questions.dispose();
  }

  getSnapshot(): CoreSnapshot {
    return {
      schemaVersion: 1,
      sequence: this.sequence,
      runtime: this.sessions.getStatus(),
      applicationData: this.applicationData.load(),
      pendingPermissions: this.permissions.getPendingRequests(),
      pendingQuestions: this.questions.getPendingQuestions(),
      ...(this.plugins ? { pluginCatalog: this.plugins.getSnapshot() } : {})
    };
  }
}
