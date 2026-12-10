import { ClipboardItem, clipboard, dialog, shell } from "electron";
import { copyFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { ImagePreviews, type ImagePreviewTarget } from "./ImagePreviews";
import type { DesktopRuntimePort } from "./DesktopRuntimePort";
import { isInside, resolveWorkspaceFile } from "../infrastructure/path-security/workspaceFiles";

/** Electron-specific capabilities kept outside the ACP and Core services. */
export class ElectronDesktopRuntime implements DesktopRuntimePort {
  private readonly initialWorkspacePath: string;
  private readonly images: ImagePreviews;
  private readonly workspaceRoots: () => string[];

  constructor(options: { initialWorkspacePath: string; generatedImagesRoot: string; workspaceRoots: () => string[] }) {
    this.initialWorkspacePath = options.initialWorkspacePath;
    this.workspaceRoots = options.workspaceRoots;
    this.images = new ImagePreviews({ generatedImagesRoot: options.generatedImagesRoot, workspaceRoots: options.workspaceRoots });
  }

  async chooseWorkspaceFolders(): Promise<string[] | null> {
    const result = await dialog.showOpenDialog({
      title: "Add folders to workspace",
      defaultPath: this.initialWorkspacePath,
      properties: ["openDirectory", "createDirectory", "multiSelections"]
    });
    if (result.canceled || !result.filePaths.length) return null;
    const selected = await Promise.all(result.filePaths.map(async (folder) => {
      const resolved = await realpath(path.resolve(folder));
      if (!(await stat(resolved)).isDirectory()) throw new Error("Select a folder.");
      return resolved;
    }));
    return [...new Set(selected)];
  }

  generatedImagePreview(requestedPath: string): Promise<string | null> {
    return this.images.generatedToken(requestedPath);
  }

  workspaceImagePreview(requestedPath: string): Promise<string | null> {
    return this.images.workspaceToken(requestedPath);
  }

  async openWorkspacePath(requestedPath: string): Promise<void> {
    const trustedFile = await resolveWorkspaceFile(this.workspaceRoots(), requestedPath);
    if (!trustedFile) throw new Error("该路径不在当前工作区内，或文件不存在。");
    const error = await shell.openPath(trustedFile);
    if (error) throw new Error(error);
  }

  async openInFileExplorer(requestedPath: string, isDirectory: boolean): Promise<void> {
    let trustedPath = await resolveWorkspaceFile(this.workspaceRoots(), requestedPath);
    if (!trustedPath && typeof requestedPath === "string") {
      try {
        const candidate = await realpath(requestedPath);
        for (const root of this.workspaceRoots()) {
          const realRoot = await realpath(root).catch(() => root);
          if (candidate === realRoot || isInside(realRoot, candidate)) { trustedPath = candidate; break; }
        }
      } catch { /* Missing or inaccessible paths are rejected below. */ }
    }
    if (!trustedPath) throw new Error("该路径不在当前工作区内，或文件不存在。");
    if (isDirectory) {
      const error = await shell.openPath(trustedPath);
      if (error) throw new Error(error);
      return;
    }
    shell.showItemInFolder(trustedPath);
  }

  async saveFileAs(sourcePath: string): Promise<boolean> {
    const trustedPath = await resolveWorkspaceFile(this.workspaceRoots(), sourcePath);
    if (!trustedPath || !(await stat(trustedPath)).isFile()) throw new Error("该文件不在当前工作区内，或文件不存在。");
    const result = await dialog.showSaveDialog({ title: "Save as", defaultPath: path.basename(trustedPath) });
    if (result.canceled || !result.filePath) return false;
    await copyFile(trustedPath, result.filePath);
    return true;
  }

  copyGeneratedImageToClipboard(requestedPath: string): Promise<void> {
    return this.images.copyGeneratedToClipboard(requestedPath, {
      writePng: async (data) => {
        const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
        await clipboard.write([new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) })]);
      }
    });
  }

  resolveImagePreview(token: string): Promise<ImagePreviewTarget | null> {
    return this.images.resolve(token);
  }

  dispose(): void { this.images.dispose(); }
}
