import type { CoreEvent, PermissionRequestEvent } from "../../../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../../../shared/contracts/core";
import type { ApplicationDataCommand, PersistedAppData } from "../../../shared/contracts/application";
import type { AgentCommunicationRuntimePort } from "./AgentCommunicationRuntimePort";
import type { AgentSessionPort } from "./AgentSessionPort";
import type { AttachmentTransferPort } from "./AttachmentTransferPort";
import type { HarnessAdministrationPort } from "./HarnessAdministrationPort";
import type { RemoteWorkspacePort } from "./RemoteWorkspacePort";
import type { WorkspaceFilePort } from "./WorkspaceFilePort";
import type { WorkspaceTodoPort } from "./WorkspaceTodoPort";
import type { PluginCatalogSnapshot } from "../../../shared/contracts/plugins";
import type { McpToolRegistration } from "../mcp/McpToolApplicationService";
import type { WorkspaceMcpToolId } from "../../../shared/workspaceMcpTools";

/** Public application boundary implemented by the Core host and consumed by transport adapters. */
export interface CorePort extends AgentSessionPort, HarnessAdministrationPort, AttachmentTransferPort, AgentCommunicationRuntimePort {
  getPendingPermissions(): PermissionRequestEvent[];
  answerPermission(approvalId: string, optionId: string): void;
  answerQuestion(questionId: string, action: "accept" | "cancel", answer?: string): void;
  dispose(): void;
  publish(event: CoreEvent): void;
  subscribe(listener: (envelope: CoreEventEnvelope) => void): () => void;
  getSnapshot(): CoreSnapshot;
  getPluginCatalog(): PluginCatalogSnapshot;
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<PluginCatalogSnapshot>;
  refreshPlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  removePlugin(pluginId: string): Promise<PluginCatalogSnapshot>;
  getPluginDirectory(): string;
  invokeMcpTool(registration: McpToolRegistration, toolId: WorkspaceMcpToolId, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  loadApplicationData(): PersistedAppData | null;
  updateApplicationData(command: ApplicationDataCommand): PersistedAppData;

  listWorkspaceTodos(workspaceId: string): ReturnType<WorkspaceTodoPort["list"]>;
  createWorkspaceTodo(input: Parameters<WorkspaceTodoPort["create"]>[0]): ReturnType<WorkspaceTodoPort["create"]>;
  updateWorkspaceTodo(input: Parameters<WorkspaceTodoPort["update"]>[0]): ReturnType<WorkspaceTodoPort["update"]>;
  deleteWorkspaceTodo(workspaceId: string, todoId: string, actorId: string): ReturnType<WorkspaceTodoPort["delete"]>;

  listRemoteConnections(): ReturnType<RemoteWorkspacePort["listConnections"]>;
  testRemoteConnection(...args: Parameters<RemoteWorkspacePort["testConnection"]>): ReturnType<RemoteWorkspacePort["testConnection"]>;
  saveRemoteConnection(...args: Parameters<RemoteWorkspacePort["saveConnection"]>): ReturnType<RemoteWorkspacePort["saveConnection"]>;
  deleteRemoteConnection(...args: Parameters<RemoteWorkspacePort["deleteConnection"]>): ReturnType<RemoteWorkspacePort["deleteConnection"]>;
  browseRemoteDirectory(...args: Parameters<RemoteWorkspacePort["browseDirectory"]>): ReturnType<RemoteWorkspacePort["browseDirectory"]>;

  listWorkspaceDirectory(...args: Parameters<WorkspaceFilePort["listDirectory"]>): ReturnType<WorkspaceFilePort["listDirectory"]>;
  watchWorkspace(workspaceId: string, subscriptionId: string, targets: Parameters<WorkspaceFilePort["watchWorkspace"]>[2]): ReturnType<WorkspaceFilePort["watchWorkspace"]>;
  createWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["createTextFile"]>): ReturnType<WorkspaceFilePort["createTextFile"]>;
  readWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["readTextFile"]>): ReturnType<WorkspaceFilePort["readTextFile"]>;
  writeWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["writeTextFile"]>): ReturnType<WorkspaceFilePort["writeTextFile"]>;
  previewWorkspaceFile(...args: Parameters<WorkspaceFilePort["previewFile"]>): ReturnType<WorkspaceFilePort["previewFile"]>;
  openExternalWorkspaceFile(...args: Parameters<WorkspaceFilePort["openExternalFile"]>): ReturnType<WorkspaceFilePort["openExternalFile"]>;
  listWorkspaceNotebookKernels(): ReturnType<WorkspaceFilePort["listNotebookKernels"]>;
  importWorkspaceMarkdownImage(...args: Parameters<WorkspaceFilePort["importMarkdownImage"]>): ReturnType<WorkspaceFilePort["importMarkdownImage"]>;
  previewWorkspaceMarkdownImage(...args: Parameters<WorkspaceFilePort["previewMarkdownImage"]>): ReturnType<WorkspaceFilePort["previewMarkdownImage"]>;
  openWorkspaceFile(...args: Parameters<WorkspaceFilePort["openFile"]>): ReturnType<WorkspaceFilePort["openFile"]>;
  openWorkspacePathInExplorer(...args: Parameters<WorkspaceFilePort["openInFileExplorer"]>): ReturnType<WorkspaceFilePort["openInFileExplorer"]>;
  saveWorkspaceFileAs(...args: Parameters<WorkspaceFilePort["saveFileAs"]>): ReturnType<WorkspaceFilePort["saveFileAs"]>;
  readWorkspaceFileForChat(...args: Parameters<WorkspaceFilePort["readFileForChat"]>): ReturnType<WorkspaceFilePort["readFileForChat"]>;
}
