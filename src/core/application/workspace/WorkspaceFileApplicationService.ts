import type { WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceNotebookKernel, WorkspaceWatchTarget } from "../../../shared/contracts/workspace";
import type { WorkspaceFileAccessPort, WorkspaceFilePreviewTarget } from "../ports/WorkspaceFileAccessPort";
import type { WorkspaceFilePort } from "../ports/WorkspaceFilePort";

export interface WorkspaceFileApplicationPorts {
  createImagePreviewToken(path: string): Promise<string | null>;
  openPath(path: string): Promise<string>;
  openInFileExplorer(path: string, isDirectory: boolean): Promise<void>;
  saveFileAs(path: string): Promise<boolean>;
}

/** GUI-facing workspace file use cases. Filesystem safety stays in its access adapter. */
export class WorkspaceFileApplicationService implements WorkspaceFilePort {
  private readonly access: WorkspaceFileAccessPort;
  private readonly ports: WorkspaceFileApplicationPorts;

  constructor(access: WorkspaceFileAccessPort, ports: WorkspaceFileApplicationPorts) {
    this.access = access;
    this.ports = ports;
  }

  listDirectory(workspaceId: string, folderIndex: number, relativePath = ""): Promise<WorkspaceFileEntry[]> {
    return this.access.listDirectory(workspaceId, folderIndex, relativePath);
  }

  watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: WorkspaceFileChange) => void): Promise<() => void> {
    return this.access.watchWorkspace(workspaceId, subscriptionId, targets, listener);
  }

  createTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry> {
    return this.access.createTextFile(workspaceId, folderIndex, relativeDirectory, fileName);
  }

  readTextFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ content: string; modifiedAt: number; revision: string }> {
    return this.access.readTextFile(workspaceId, folderIndex, relativePath);
  }

  writeTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false): Promise<{ modifiedAt: number; revision: string }> {
    return this.access.writeTextFile(workspaceId, folderIndex, relativePath, content, expectedRevision, overwriteExternal);
  }

  previewFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview> {
    return this.access.previewFile(workspaceId, folderIndex, relativePath);
  }

  openExternalFile(filePath: string) {
    return this.access.openExternalFile(filePath);
  }

  listNotebookKernels(): Promise<WorkspaceNotebookKernel[]> {
    return this.access.listNotebookKernels();
  }

  importMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array): Promise<{ relativePath: string }> {
    return this.access.importMarkdownImage(workspaceId, folderIndex, markdownPath, fileName, content);
  }

  async previewMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null> {
    const imagePath = await this.access.resolveMarkdownImage(workspaceId, folderIndex, markdownPath, imageSource);
    if (!imagePath) return null;
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(imagePath)) return imagePath;
    return this.ports.createImagePreviewToken(imagePath);
  }

  async openFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<void> {
    const filePath = await this.access.resolveFileForOpen(workspaceId, folderIndex, relativePath);
    const error = await this.ports.openPath(filePath);
    if (error) throw new Error(error);
  }

  async openInFileExplorer(workspaceId: string, folderIndex: number, relativePath: string): Promise<void> {
    const target = await this.access.resolveWorkspacePath(workspaceId, folderIndex, relativePath);
    await this.ports.openInFileExplorer(target.path, target.isDirectory);
  }

  async saveFileAs(workspaceId: string, folderIndex: number, relativePath: string): Promise<boolean> {
    const filePath = await this.access.resolveFileForOpen(workspaceId, folderIndex, relativePath);
    return this.ports.saveFileAs(filePath);
  }

  readFileForChat(workspaceId: string, folderIndex: number, relativePath: string) {
    return this.access.readFileForChat(workspaceId, folderIndex, relativePath);
  }

  resolvePreviewToken(token: string): Promise<WorkspaceFilePreviewTarget | null> {
    return this.access.resolvePreviewToken(token);
  }

  dispose(): void {
    this.access.dispose();
  }
}
