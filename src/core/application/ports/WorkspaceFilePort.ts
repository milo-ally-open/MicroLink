import type { ExternalWorkspaceFileOpen, WorkspaceFileAttachmentData, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceWatchTarget } from "../../../shared/contracts/workspace";

/** Workspace file use cases exposed by Core; desktop effects stay behind adapters. */
export interface WorkspaceFilePort {
  listDirectory(workspaceId: string, folderIndex: number, relativePath?: string): Promise<WorkspaceFileEntry[]>;
  watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: WorkspaceFileChange) => void): Promise<() => void>;
  createTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry>;
  readTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal?: boolean): Promise<{ modifiedAt: number; revision: string }>;
  previewFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview>;
  openExternalFile(filePath: string): Promise<ExternalWorkspaceFileOpen>;
  listNotebookKernels(): Promise<WorkspaceNotebookKernel[]>;
  importMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }>;
  previewMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null>;
  openFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
  openInFileExplorer(workspaceId: string, folderIndex: number, relativePath: string): Promise<void>;
  saveFileAs(workspaceId: string, folderIndex: number, relativePath: string): Promise<boolean>;
  readFileForChat(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFileAttachmentData>;
}
