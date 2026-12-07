import type { AcpEvent } from "../../../shared/contracts/events";
import type { CoreEventEnvelope, CoreSnapshot } from "../../../shared/contracts/core";
import type { ApplicationDataCommand, PersistedAppData } from "../../../shared/contracts/application";
import type { AgentRuntimePort } from "./AgentRuntimePort";
import type { RemoteWorkspacePort } from "./RemoteWorkspacePort";
import type { WorkspaceFilePort } from "./WorkspaceFilePort";
import type { WorkspaceTodoPort } from "./WorkspaceTodoPort";

/** Public application boundary implemented by the Core host and consumed by transport adapters. */
export interface CorePort extends AgentRuntimePort {
  publish(event: AcpEvent): void;
  subscribe(listener: (envelope: CoreEventEnvelope) => void): () => void;
  getSnapshot(): CoreSnapshot;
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
  watchWorkspace(...args: Parameters<WorkspaceFilePort["watchWorkspace"]>): ReturnType<WorkspaceFilePort["watchWorkspace"]>;
  createWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["createTextFile"]>): ReturnType<WorkspaceFilePort["createTextFile"]>;
  readWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["readTextFile"]>): ReturnType<WorkspaceFilePort["readTextFile"]>;
  writeWorkspaceTextFile(...args: Parameters<WorkspaceFilePort["writeTextFile"]>): ReturnType<WorkspaceFilePort["writeTextFile"]>;
  previewWorkspaceFile(...args: Parameters<WorkspaceFilePort["previewFile"]>): ReturnType<WorkspaceFilePort["previewFile"]>;
  listWorkspaceNotebookKernels(): ReturnType<WorkspaceFilePort["listNotebookKernels"]>;
  importWorkspaceMarkdownImage(...args: Parameters<WorkspaceFilePort["importMarkdownImage"]>): ReturnType<WorkspaceFilePort["importMarkdownImage"]>;
  previewWorkspaceMarkdownImage(...args: Parameters<WorkspaceFilePort["previewMarkdownImage"]>): ReturnType<WorkspaceFilePort["previewMarkdownImage"]>;
  openWorkspaceFile(...args: Parameters<WorkspaceFilePort["openFile"]>): ReturnType<WorkspaceFilePort["openFile"]>;
}
