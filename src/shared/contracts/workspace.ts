import type { AgentId } from "./agent";

export type WorkspaceTodoStatus = "open" | "in_progress" | "done";

export type RemoteAuthMethod = "password" | "private-key" | "ssh-agent";

/** Non-secret connection metadata that may be shown to the renderer. */
export interface RemoteConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: RemoteAuthMethod;
  hostFingerprint: string;
  identityFile?: string;
  lastTestedAt: number;
  credentialStored: boolean;
}

/** Secrets are sent to the Electron main process only for an explicit connect/save action. */
export interface RemoteConnectionInput {
  id?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: RemoteAuthMethod;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  identityFile?: string;
}

export type WorkspaceFolderAssociation =
  | { id: string; kind: "local"; path: string }
  | { id: string; kind: "remote"; connectionId: string; path: string };

export interface RemoteDirectoryEntry {
  name: string;
  path: string;
  kind: "directory" | "file";
  size: number;
  modifiedAt: number;
}

export interface RemoteDirectoryListing {
  /** Canonical absolute path returned by the SSH server. */
  path: string;
  entries: RemoteDirectoryEntry[];
}

export interface RemoteConnectionTestResult {
  fingerprint: string;
  trusted: boolean;
  host: string;
}

export interface WorkspaceTodo {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  status: WorkspaceTodoStatus;
  createdByAgentId: AgentId;
  updatedByAgentId: AgentId;
  claimedByAgentId?: AgentId | null;
  createdAt: number;
  updatedAt: number;
}

export type WorkspaceFileEntryKind = "directory" | "text" | "preview" | "unsupported";

export interface WorkspaceFileEntry {
  name: string;
  /** Relative to the selected linked folder; never an absolute system path. */
  relativePath: string;
  kind: WorkspaceFileEntryKind;
  size: number;
  modifiedAt: number;
}

/** A user-opened local file outside workspace roots. It is viewed read-only and is not tracked by turn diffs. */
export interface ExternalWorkspaceFileOpen {
  path: string;
  entry: WorkspaceFileEntry;
  content?: string;
  preview?: WorkspaceFilePreview;
}

export interface WorkspaceFileAttachmentData {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export type WorkspaceFileChangeKind = "add" | "change" | "unlink" | "addDir" | "unlinkDir";

export interface WorkspaceFileChange {
  workspaceId: string;
  /** Index into the workspace's currently linked folders. */
  folderIndex: number;
  /** Path relative to that linked folder; absolute paths never cross IPC. */
  relativePath: string;
  kind: WorkspaceFileChangeKind;
  size: number;
  modifiedAt: number;
  /** Bounded unified diff, present when a text-file baseline is available. */
  patch?: string;
}

export interface WorkspaceWatchTarget {
  /** Index into the workspace's currently linked folders. */
  folderIndex: number;
  /** Existing directory relative to the linked folder root. */
  relativePath: string;
}

export type WorkspacePreviewAssetKind = "document" | "image" | "video" | "audio";

export type WorkspacePreviewKind = WorkspacePreviewAssetKind | "notebook";

export interface WorkspaceNotebookOutputText {
  kind: "stream" | "text" | "markdown" | "error";
  text: string;
  name?: string;
}

export interface WorkspaceNotebookOutputImage {
  kind: "image";
  dataUrl: string;
  mimeType: string;
}

export type WorkspaceNotebookOutput = WorkspaceNotebookOutputText | WorkspaceNotebookOutputImage;

export interface WorkspaceNotebookCell {
  kind: "markdown" | "code" | "raw";
  source: string;
  executionCount: number | string | null;
  outputs: WorkspaceNotebookOutput[];
}

export interface WorkspaceNotebookDocument {
  kernelName: string;
  language: string;
  cells: WorkspaceNotebookCell[];
  truncated: boolean;
}

export interface WorkspaceNotebookKernel {
  id: string;
  name: string;
  displayName: string;
  language: string;
  source: "local" | "wsl";
  distribution?: string;
}

interface WorkspaceFilePreviewBase {
  name: string;
  mimeType: string;
  size: number;
  modifiedAt: number;
}

export type WorkspaceFilePreview = WorkspaceFilePreviewBase & (
  | { kind: "notebook"; notebook: WorkspaceNotebookDocument }
  | { kind: WorkspacePreviewAssetKind; url: string }
);
