import type { AcpEvent } from "../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../shared/contracts/core";
import type { ApplicationDataCommand, PersistedAppData } from "../shared/contracts/application";
import type { AgentRuntimePort } from "./application/ports/AgentRuntimePort";
import type { CorePort } from "./application/ports/CorePort";
import type { UserQuestionPort } from "./application/ports/UserQuestionPort";
import type { ApplicationDataPort } from "./application/ports/ApplicationDataPort";
import type { WorkspaceTodo, WorkspaceTodoStatus, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceWatchTarget } from "../shared/contracts/workspace";
import type { RemoteWorkspacePort } from "./application/ports/RemoteWorkspacePort";
import type { WorkspaceTodoPort } from "./application/ports/WorkspaceTodoPort";
import type { WorkspaceFilePort } from "./application/ports/WorkspaceFilePort";

export interface CoreApplicationServices {
  workspaceTodos: WorkspaceTodoPort;
  remoteWorkspace: RemoteWorkspacePort;
  workspaceFiles: WorkspaceFilePort;
}

/** Transport-neutral application facade. Electron, a future mobile transport, or tests can host it. */
export class CoreService implements CorePort {
  private sequence = 0;
  private readonly listeners = new Set<(envelope: CoreEventEnvelope) => void>();
  private readonly runtime: AgentRuntimePort;
  private readonly applicationData: ApplicationDataPort;
  private readonly questions: UserQuestionPort;
  private readonly workspaceTodos: WorkspaceTodoPort | null;
  private readonly remoteWorkspace: RemoteWorkspacePort | null;
  private readonly workspaceFiles: WorkspaceFilePort | null;

  constructor(
    runtime: AgentRuntimePort,
    applicationData: ApplicationDataPort,
    questions: UserQuestionPort,
    applicationServices?: CoreApplicationServices
  ) {
    this.runtime = runtime;
    this.applicationData = applicationData;
    this.questions = questions;
    this.workspaceTodos = applicationServices?.workspaceTodos ?? null;
    this.remoteWorkspace = applicationServices?.remoteWorkspace ?? null;
    this.workspaceFiles = applicationServices?.workspaceFiles ?? null;
  }

  publish(event: AcpEvent): void {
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
    return this.applicationData.execute(command);
  }

  private requireWorkspaceTodos(): WorkspaceTodoPort {
    if (!this.workspaceTodos) throw new Error("Workspace todo service is not configured.");
    return this.workspaceTodos;
  }

  private requireRemoteWorkspace(): RemoteWorkspacePort {
    if (!this.remoteWorkspace) throw new Error("Remote workspace service is not configured.");
    return this.remoteWorkspace;
  }

  private requireWorkspaceFiles(): WorkspaceFilePort {
    if (!this.workspaceFiles) throw new Error("Workspace file service is not configured.");
    return this.workspaceFiles;
  }

  listWorkspaceTodos(workspaceId: string): WorkspaceTodo[] { return this.requireWorkspaceTodos().list(workspaceId); }
  createWorkspaceTodo(input: { workspaceId: string; title: string; description?: string; actorId: string }): WorkspaceTodo { return this.requireWorkspaceTodos().create(input); }
  updateWorkspaceTodo(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo { return this.requireWorkspaceTodos().update(input); }
  deleteWorkspaceTodo(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo { return this.requireWorkspaceTodos().delete(workspaceId, todoId, actorId); }

  listRemoteConnections(): ReturnType<RemoteWorkspacePort["listConnections"]> { return this.requireRemoteWorkspace().listConnections(); }
  testRemoteConnection(...args: Parameters<RemoteWorkspacePort["testConnection"]>): ReturnType<RemoteWorkspacePort["testConnection"]> { return this.requireRemoteWorkspace().testConnection(...args); }
  saveRemoteConnection(...args: Parameters<RemoteWorkspacePort["saveConnection"]>): ReturnType<RemoteWorkspacePort["saveConnection"]> { return this.requireRemoteWorkspace().saveConnection(...args); }
  deleteRemoteConnection(...args: Parameters<RemoteWorkspacePort["deleteConnection"]>): ReturnType<RemoteWorkspacePort["deleteConnection"]> { return this.requireRemoteWorkspace().deleteConnection(...args); }
  browseRemoteDirectory(...args: Parameters<RemoteWorkspacePort["browseDirectory"]>): ReturnType<RemoteWorkspacePort["browseDirectory"]> { return this.requireRemoteWorkspace().browseDirectory(...args); }

  listWorkspaceDirectory(workspaceId: string, folderIndex: number, relativePath?: string) { return this.requireWorkspaceFiles().listDirectory(workspaceId, folderIndex, relativePath); }
  watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: WorkspaceFileChange) => void) { return this.requireWorkspaceFiles().watchWorkspace(workspaceId, subscriptionId, targets, listener); }
  createWorkspaceTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry> { return this.requireWorkspaceFiles().createTextFile(workspaceId, folderIndex, relativeDirectory, fileName); }
  readWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string) { return this.requireWorkspaceFiles().readTextFile(workspaceId, folderIndex, relativePath); }
  writeWorkspaceTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false) { return this.requireWorkspaceFiles().writeTextFile(workspaceId, folderIndex, relativePath, content, expectedRevision, overwriteExternal); }
  previewWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview> { return this.requireWorkspaceFiles().previewFile(workspaceId, folderIndex, relativePath); }
  listWorkspaceNotebookKernels(): Promise<WorkspaceNotebookKernel[]> { return this.requireWorkspaceFiles().listNotebookKernels(); }
  importWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array) { return this.requireWorkspaceFiles().importMarkdownImage(workspaceId, folderIndex, markdownPath, fileName, content); }
  previewWorkspaceMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null> { return this.requireWorkspaceFiles().previewMarkdownImage(workspaceId, folderIndex, markdownPath, imageSource); }
  openWorkspaceFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void> { return this.requireWorkspaceFiles().openFile(workspaceId, folderIndex, relativePath); }

  getStatus(): ReturnType<AgentRuntimePort["getStatus"]> { return this.runtime.getStatus(); }
  getPendingPermissions(): ReturnType<AgentRuntimePort["getPendingPermissions"]> { return this.runtime.getPendingPermissions(); }
  getExtensionInventory(): ReturnType<AgentRuntimePort["getExtensionInventory"]> { return this.runtime.getExtensionInventory(); }
  prompt(...args: Parameters<AgentRuntimePort["prompt"]>): ReturnType<AgentRuntimePort["prompt"]> { return this.runtime.prompt(...args); }
  deleteConversation(...args: Parameters<AgentRuntimePort["deleteConversation"]>): ReturnType<AgentRuntimePort["deleteConversation"]> { return this.runtime.deleteConversation(...args); }
  cancel(...args: Parameters<AgentRuntimePort["cancel"]>): ReturnType<AgentRuntimePort["cancel"]> { return this.runtime.cancel(...args); }
  cancelAgent(...args: Parameters<AgentRuntimePort["cancelAgent"]>): ReturnType<AgentRuntimePort["cancelAgent"]> { return this.runtime.cancelAgent(...args); }
  configureAgents(...args: Parameters<AgentRuntimePort["configureAgents"]>): ReturnType<AgentRuntimePort["configureAgents"]> { return this.runtime.configureAgents(...args); }
  configureHarnesses(...args: Parameters<AgentRuntimePort["configureHarnesses"]>): ReturnType<AgentRuntimePort["configureHarnesses"]> { return this.runtime.configureHarnesses(...args); }
  refreshHarnessInstallations(...args: Parameters<AgentRuntimePort["refreshHarnessInstallations"]>): ReturnType<AgentRuntimePort["refreshHarnessInstallations"]> { return this.runtime.refreshHarnessInstallations(...args); }
  testHarnessConfiguration(...args: Parameters<AgentRuntimePort["testHarnessConfiguration"]>): ReturnType<AgentRuntimePort["testHarnessConfiguration"]> { return this.runtime.testHarnessConfiguration(...args); }
  listAgentModels(...args: Parameters<AgentRuntimePort["listAgentModels"]>): ReturnType<AgentRuntimePort["listAgentModels"]> { return this.runtime.listAgentModels(...args); }
  getAgentCapabilities(...args: Parameters<AgentRuntimePort["getAgentCapabilities"]>): ReturnType<AgentRuntimePort["getAgentCapabilities"]> { return this.runtime.getAgentCapabilities(...args); }
  authenticateAgent(...args: Parameters<AgentRuntimePort["authenticateAgent"]>): ReturnType<AgentRuntimePort["authenticateAgent"]> { return this.runtime.authenticateAgent(...args); }
  authenticateHarness(...args: Parameters<AgentRuntimePort["authenticateHarness"]>): ReturnType<AgentRuntimePort["authenticateHarness"]> { return this.runtime.authenticateHarness(...args); }
  startDeepSeekLogin(...args: Parameters<AgentRuntimePort["startDeepSeekLogin"]>): ReturnType<AgentRuntimePort["startDeepSeekLogin"]> { return this.runtime.startDeepSeekLogin(...args); }
  getDeepSeekLoginState(...args: Parameters<AgentRuntimePort["getDeepSeekLoginState"]>): ReturnType<AgentRuntimePort["getDeepSeekLoginState"]> { return this.runtime.getDeepSeekLoginState(...args); }
  cancelDeepSeekLogin(...args: Parameters<AgentRuntimePort["cancelDeepSeekLogin"]>): ReturnType<AgentRuntimePort["cancelDeepSeekLogin"]> { return this.runtime.cancelDeepSeekLogin(...args); }
  startCodexLogin(...args: Parameters<AgentRuntimePort["startCodexLogin"]>): ReturnType<AgentRuntimePort["startCodexLogin"]> { return this.runtime.startCodexLogin(...args); }
  getCodexLoginState(...args: Parameters<AgentRuntimePort["getCodexLoginState"]>): ReturnType<AgentRuntimePort["getCodexLoginState"]> { return this.runtime.getCodexLoginState(...args); }
  cancelCodexLogin(...args: Parameters<AgentRuntimePort["cancelCodexLogin"]>): ReturnType<AgentRuntimePort["cancelCodexLogin"]> { return this.runtime.cancelCodexLogin(...args); }
  getHarnessUsage(...args: Parameters<AgentRuntimePort["getHarnessUsage"]>): ReturnType<AgentRuntimePort["getHarnessUsage"]> { return this.runtime.getHarnessUsage(...args); }
  hasDeepSeekUsageApiKey(): ReturnType<AgentRuntimePort["hasDeepSeekUsageApiKey"]> { return this.runtime.hasDeepSeekUsageApiKey(); }
  saveDeepSeekUsageApiKey(...args: Parameters<AgentRuntimePort["saveDeepSeekUsageApiKey"]>): ReturnType<AgentRuntimePort["saveDeepSeekUsageApiKey"]> { return this.runtime.saveDeepSeekUsageApiKey(...args); }
  startAttachmentUpload(...args: Parameters<AgentRuntimePort["startAttachmentUpload"]>): ReturnType<AgentRuntimePort["startAttachmentUpload"]> { return this.runtime.startAttachmentUpload(...args); }
  writeAttachmentUploadChunk(...args: Parameters<AgentRuntimePort["writeAttachmentUploadChunk"]>): ReturnType<AgentRuntimePort["writeAttachmentUploadChunk"]> { return this.runtime.writeAttachmentUploadChunk(...args); }
  finishAttachmentUpload(...args: Parameters<AgentRuntimePort["finishAttachmentUpload"]>): ReturnType<AgentRuntimePort["finishAttachmentUpload"]> { return this.runtime.finishAttachmentUpload(...args); }
  abortAttachmentUpload(...args: Parameters<AgentRuntimePort["abortAttachmentUpload"]>): ReturnType<AgentRuntimePort["abortAttachmentUpload"]> { return this.runtime.abortAttachmentUpload(...args); }
  startCommunication(): ReturnType<AgentRuntimePort["startCommunication"]> { return this.runtime.startCommunication(); }
  answerPermission(...args: Parameters<AgentRuntimePort["answerPermission"]>): ReturnType<AgentRuntimePort["answerPermission"]> { return this.runtime.answerPermission(...args); }
  answerQuestion(...args: Parameters<AgentRuntimePort["answerQuestion"]>): ReturnType<AgentRuntimePort["answerQuestion"]> { return this.runtime.answerQuestion(...args); }

  getSnapshot(): CoreSnapshot {
    return {
      schemaVersion: 1,
      sequence: this.sequence,
      runtime: this.runtime.getStatus(),
      applicationData: this.applicationData.load(),
      pendingPermissions: this.runtime.getPendingPermissions(),
      pendingQuestions: this.questions.getPendingQuestions()
    };
  }
}
