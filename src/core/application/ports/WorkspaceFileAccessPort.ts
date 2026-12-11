import type { ExternalWorkspaceFileOpen, WorkspaceFileAttachmentData, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceWatchTarget } from "../../../shared/contracts/workspace";

export interface WorkspaceFilePreviewTarget {
  path: string;
  name: string;
  mimeType: string;
  kind: string;
  size: number;
  modifiedAt: number;
}

/** Safe filesystem capabilities used by workspace file use cases. */
export interface WorkspaceFileAccessPort {
  listDirectory(workspaceId: string, folderIndex: number, relativePath?: string): Promise<WorkspaceFileEntry[]>;
  watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: WorkspaceFileChange) => void): Promise<() => void>;
  createTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry>;
  readTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal?: boolean): Promise<{ modifiedAt: number; revision: string }>;
  previewFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview>;
  openExternalFile(filePath: string): Promise<ExternalWorkspaceFileOpen>;
  listNotebookKernels(): Promise<WorkspaceNotebookKernel[]>;
  importMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }>;
  resolveMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null>;
  resolveFileForOpen(workspaceId: string, folderIndex: number, relativePath: string): Promise<string>;
  resolveWorkspacePath(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ path: string; isDirectory: boolean }>;
  readFileForChat(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFileAttachmentData>;
  resolvePreviewToken(token: string): Promise<WorkspaceFilePreviewTarget | null>;
  dispose(): void;
}
