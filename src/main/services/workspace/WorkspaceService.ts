import { realpath, stat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { dialog } from "electron";

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export class WorkspaceService {
  private roots: string[];

  constructor(initialRoots: string | string[]) {
    const roots = Array.isArray(initialRoots) ? initialRoots : [initialRoots];
    this.roots = roots.map((root) => path.resolve(root));
  }

  get path(): string {
    return this.roots[0] ?? process.cwd();
  }

  get paths(): string[] {
    return [...this.roots];
  }

  async setPath(directory: string): Promise<string> {
    const resolved = await realpath(path.resolve(directory));
    if (!(await stat(resolved)).isDirectory()) throw new Error("The workspace path must be a directory.");
    this.roots = [resolved];
    return resolved;
  }

  async setPaths(directories: string[]): Promise<string[]> {
    if (!Array.isArray(directories) || directories.length < 1 || directories.length > 20) {
      throw new Error("A workspace must have between 1 and 20 local folders.");
    }
    const resolved = await Promise.all(directories.map(async (directory) => {
      const real = await realpath(path.resolve(directory));
      if (!(await stat(real)).isDirectory()) throw new Error("Workspace paths must point to directories.");
      return real;
    }));
    this.roots = [...new Set(resolved)];
    return this.paths;
  }

  async choosePaths(): Promise<string[] | null> {
    const result = await dialog.showOpenDialog({
      title: "Add folders to workspace",
      defaultPath: this.path,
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

  async readTextFile(filePath: string, line?: number, limit?: number): Promise<string> {
    const safePath = await this.resolveInside(filePath, true);
    const contents = await readFile(safePath, "utf8");
    if (line === undefined && limit === undefined) return contents;
    const lines = contents.split(/\r?\n/);
    const start = Number.isInteger(line) && line! > 1 ? line! - 1 : 0;
    const selected = Number.isInteger(limit) && limit! >= 0 ? lines.slice(start, start + limit!) : lines.slice(start);
    return selected.join("\n");
  }

  async writeTextFile(filePath: string, contents: string): Promise<void> {
    const safePath = await this.resolveInside(filePath, false);
    await writeFile(safePath, contents, "utf8");
  }

  async writeBinaryFile(filePath: string, contents: Uint8Array): Promise<void> {
    const safePath = await this.resolveInside(filePath, false);
    await writeFile(safePath, contents);
  }

  async validateFilePath(filePath: string): Promise<string> {
    const safePath = await this.resolveInside(filePath, true);
    if (!(await stat(safePath)).isFile()) throw new Error("The attachment path must point to a file.");
    return safePath;
  }

  private async resolveInside(filePath: string, mustExist: boolean): Promise<string> {
    if (!path.isAbsolute(filePath)) throw new Error("The file path must be absolute.");
    const candidate = path.resolve(filePath);
    if (!this.roots.some((root) => isInside(root, candidate))) throw new Error("The file path is outside the current workspace.");

    if (mustExist) {
      const actual = await realpath(candidate);
      if (!this.roots.some((root) => isInside(root, actual))) throw new Error("The resolved file path is outside the current workspace.");
      return actual;
    }

    const parent = await realpath(path.dirname(candidate));
    if (!this.roots.some((root) => isInside(root, parent))) throw new Error("The target directory is outside the current workspace.");
    try {
      const actual = await realpath(candidate);
      if (!this.roots.some((root) => isInside(root, actual))) throw new Error("The target path is outside the current workspace.");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return path.join(parent, path.basename(candidate));
  }

  displayPath(filePath: string): string {
    const resolved = path.resolve(filePath);
    const root = this.roots.find((candidate) => isInside(candidate, resolved));
    if (!root) return resolved;
    const relativePath = path.relative(root, resolved);
    return path.join(path.basename(root), relativePath) || path.basename(root);
  }
}
