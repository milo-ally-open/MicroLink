import path from "node:path";
import type { WorkspaceFileAttachmentData, WorkspaceFileChange, WorkspaceFileEntry, WorkspaceFilePreview, WorkspaceFolderAssociation, WorkspaceWatchTarget } from "../../shared/contracts/workspace";
import { isSpecialWorkspaceTextFileName, MIME_TYPES, TEXT_EXTENSIONS } from "../../shared/workspaceFileTypes";
import type { WorkspaceFileAccessPort, WorkspaceFilePreviewTarget } from "../../core/application/ports/WorkspaceFileAccessPort";
import { FileWorkbenchService } from "../services/workspace/FileWorkbenchService";
import { RemoteWorkspaceService } from "./RemoteWorkspaceService";

/** Routes workspace file use cases to the local filesystem or SSH/SFTP adapter. */
export class CompositeWorkspaceFileAccess implements WorkspaceFileAccessPort {
  constructor(
    private readonly local: FileWorkbenchService,
    private readonly remote: RemoteWorkspaceService,
    private readonly getAssociations: (workspaceId: string) => WorkspaceFolderAssociation[] | null,
    private readonly isForeground: () => boolean
  ) {}

  async listDirectory(workspaceId: string, folderIndex: number, relativePath = ""): Promise<WorkspaceFileEntry[]> {
    const root = this.requireRoot(workspaceId, folderIndex);
    if (root.association.kind === "local") return this.local.listDirectory(workspaceId, root.localIndex, relativePath);
    const entries = await this.remote.listWorkspaceDirectory(workspaceId, root.association.connectionId, this.remotePath(root.association, relativePath));
    return entries.map((entry) => ({
      name: entry.name,
      relativePath: relativePath ? path.posix.join(relativePath, entry.name) : entry.name,
      kind: entry.kind === "directory" ? "directory" : remoteFileKind(entry.name),
      size: entry.size,
      modifiedAt: entry.modifiedAt
    })).sort((left, right) => left.kind === "directory" && right.kind !== "directory" ? -1 : right.kind === "directory" && left.kind !== "directory" ? 1 : left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" }));
  }

  async watchWorkspace(workspaceId: string, subscriptionId: string, targets: WorkspaceWatchTarget[], listener: (change: WorkspaceFileChange) => void): Promise<() => void> {
    const roots = this.getRoots(workspaceId);
    const localTargets: WorkspaceWatchTarget[] = [];
    for (const target of targets) {
      const root = roots[target.folderIndex];
      if (root?.association.kind === "local") localTargets.push({ ...target, folderIndex: root.localIndex });
    }
    const stops: Array<() => void> = [];
    try {
      if (localTargets.length) {
        const localRoots = roots.filter((root) => root.association.kind === "local");
        stops.push(await this.local.watchWorkspace(workspaceId, `${subscriptionId}:local`, localTargets, (change) => {
          const folderIndex = localRoots.findIndex((root) => root.localIndex === change.folderIndex);
          if (folderIndex >= 0) {
            const globalIndex = roots.findIndex((root) => root.localIndex === change.folderIndex && root.association.kind === "local");
            if (globalIndex >= 0) listener({ ...change, workspaceId, folderIndex: globalIndex });
          }
        }));
      }
      const remoteStop = await this.remote.watchWorkspace(workspaceId, subscriptionId, targets, (change) => listener({ workspaceId, ...change }), this.isForeground);
      stops.push(remoteStop);
      if (!stops.length) throw new Error("There are no workspace folders to monitor.");
    } catch (error) {
      for (const stop of stops) stop();
      throw error;
    }
    let released = false;
    return () => { if (released) return; released = true; for (const stop of stops) stop(); };
  }

  async createTextFile(workspaceId: string, folderIndex: number, relativeDirectory: string, fileName: string): Promise<WorkspaceFileEntry> {
    const root = this.requireRoot(workspaceId, folderIndex);
    if (root.association.kind === "local") return this.local.createTextFile(workspaceId, root.localIndex, relativeDirectory, fileName);
    const result = await this.remote.createWorkspaceTextFile(workspaceId, root.association.connectionId, this.remotePath(root.association, relativeDirectory), fileName);
    return { name: result.name, relativePath: relativeDirectory ? path.posix.join(relativeDirectory, result.name) : result.name, kind: "text", size: result.size, modifiedAt: result.modifiedAt };
  }

  readTextFile(workspaceId: string, folderIndex: number, relativePath: string) {
    const root = this.requireRoot(workspaceId, folderIndex);
    return root.association.kind === "local"
      ? this.local.readTextFile(workspaceId, root.localIndex, relativePath)
      : this.remote.readWorkspaceFile(workspaceId, root.association.connectionId, this.remotePath(root.association, relativePath));
  }

  writeTextFile(workspaceId: string, folderIndex: number, relativePath: string, content: string, expectedRevision?: string, overwriteExternal = false) {
    const root = this.requireRoot(workspaceId, folderIndex);
    return root.association.kind === "local"
      ? this.local.writeTextFile(workspaceId, root.localIndex, relativePath, content, expectedRevision, overwriteExternal)
      : this.remote.writeWorkspaceFile(workspaceId, root.association.connectionId, this.remotePath(root.association, relativePath), content, expectedRevision, overwriteExternal);
  }

  previewFile(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFilePreview> {
    const root = this.requireRoot(workspaceId, folderIndex);
    return root.association.kind === "local"
      ? this.local.previewFile(workspaceId, root.localIndex, relativePath)
      : this.remote.previewWorkspaceFile(workspaceId, root.association.connectionId, this.remotePath(root.association, relativePath));
  }

  openExternalFile(filePath: string) { return this.local.openExternalFile(filePath); }

  listNotebookKernels() { return this.local.listNotebookKernels(); }

  importMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, fileName: string, content: Uint8Array) {
    const root = this.requireRoot(workspaceId, folderIndex);
    return root.association.kind === "local"
      ? this.local.importMarkdownImage(workspaceId, root.localIndex, markdownPath, fileName, content)
      : this.remote.importWorkspaceMarkdownImage(workspaceId, root.association.connectionId, this.remotePath(root.association, markdownPath), fileName, content);
  }

  resolveMarkdownImage(workspaceId: string, folderIndex: number, markdownPath: string, imageSource: string): Promise<string | null> {
    const root = this.requireRoot(workspaceId, folderIndex);
    return root.association.kind === "local"
      ? this.local.resolveMarkdownImage(workspaceId, root.localIndex, markdownPath, imageSource)
      : this.remote.resolveWorkspaceMarkdownImage(workspaceId, root.association.connectionId, this.remotePath(root.association, markdownPath), imageSource);
  }

  resolveFileForOpen(workspaceId: string, folderIndex: number, relativePath: string): Promise<string> {
    const root = this.requireRoot(workspaceId, folderIndex);
    if (root.association.kind !== "local") throw new Error("Remote files can be viewed in the workbench, but cannot be opened by a local desktop application directly.");
    return this.local.resolveFileForOpen(workspaceId, root.localIndex, relativePath);
  }

  resolveWorkspacePath(workspaceId: string, folderIndex: number, relativePath: string): Promise<{ path: string; isDirectory: boolean }> {
    const root = this.requireRoot(workspaceId, folderIndex);
    if (root.association.kind !== "local") throw new Error("Remote folders cannot be opened by the local File Explorer.");
    return this.local.resolveWorkspacePath(workspaceId, root.localIndex, relativePath);
  }

  async readFileForChat(workspaceId: string, folderIndex: number, relativePath: string): Promise<WorkspaceFileAttachmentData> {
    const root = this.requireRoot(workspaceId, folderIndex);
    if (root.association.kind === "local") return this.local.readFileForChat(workspaceId, root.localIndex, relativePath);
    const name = path.posix.basename(relativePath);
    if (remoteFileKind(name) !== "text") throw new Error("Only text files from remote folders can be added to chat.");
    const result = await this.remote.readWorkspaceFile(workspaceId, root.association.connectionId, this.remotePath(root.association, relativePath));
    const bytes = new TextEncoder().encode(result.content);
    if (bytes.byteLength > 20 * 1024 * 1024) throw new Error("Files larger than 20 MB cannot be added to chat.");
    return { name, mimeType: "text/plain", bytes };
  }

  resolvePreviewToken(token: string): Promise<WorkspaceFilePreviewTarget | null> { return this.local.resolvePreviewToken(token); }

  dispose(): void { this.local.dispose(); this.remote.dispose(); }

  private getRoots(workspaceId: string): Array<{ association: WorkspaceFolderAssociation; localIndex: number }> {
    const associations = this.getAssociations(workspaceId) ?? [];
    let localIndex = 0;
    return associations.map((association) => {
      const index = association.kind === "local" ? localIndex++ : -1;
      return { association, localIndex: index };
    });
  }

  private requireRoot(workspaceId: string, folderIndex: number): { association: WorkspaceFolderAssociation; localIndex: number } {
    if (!Number.isInteger(folderIndex) || folderIndex < 0 || folderIndex >= 20) throw new Error("Invalid workspace folder selection.");
    const root = this.getRoots(workspaceId)[folderIndex];
    if (!root) throw new Error("The selected workspace folder is no longer linked.");
    return root;
  }

  private remotePath(association: Extract<WorkspaceFolderAssociation, { kind: "remote" }>, relativePath: string): string {
    if (typeof relativePath !== "string" || relativePath.includes("\0") || relativePath.length > 4096 || path.posix.isAbsolute(relativePath) || /^[A-Za-z]:/.test(relativePath) || relativePath.startsWith("\\\\")) throw new Error("Invalid workspace-relative remote path.");
    const segments = relativePath.split(/[\\/]/).filter((segment) => segment && segment !== ".");
    if (segments.includes("..")) throw new Error("The requested remote path is outside this linked folder.");
    return path.posix.join(association.path, ...segments);
  }
}

function remoteFileKind(fileName: string): WorkspaceFileEntry["kind"] {
  const extension = path.posix.extname(fileName).toLowerCase();
  if (extension === ".ipynb") return "text";
  if (MIME_TYPES[extension]) return "preview";
  if (TEXT_EXTENSIONS.has(extension) || isSpecialWorkspaceTextFileName(fileName)) return "text";
  return "unsupported";
}
