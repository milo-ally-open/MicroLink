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
    if (!(await stat(resolved)).isDirectory()) throw new Error("请选择一个文件夹作为工作空间。");
    this.roots = [resolved];
    return resolved;
  }

  async setPaths(directories: string[]): Promise<string[]> {
    if (!Array.isArray(directories) || directories.length < 1 || directories.length > 20) {
      throw new Error("一个工作空间需要 1 到 20 个本地文件夹。");
    }
    const resolved = await Promise.all(directories.map(async (directory) => {
      const real = await realpath(path.resolve(directory));
      if (!(await stat(real)).isDirectory()) throw new Error("工作空间中的路径必须是文件夹。");
      return real;
    }));
    this.roots = [...new Set(resolved)];
    return this.paths;
  }

  async choosePaths(): Promise<string[] | null> {
    const result = await dialog.showOpenDialog({
      title: "为工作空间添加文件夹",
      defaultPath: this.path,
      properties: ["openDirectory", "createDirectory", "multiSelections"]
    });
    if (result.canceled || !result.filePaths.length) return null;
    const selected = await Promise.all(result.filePaths.map(async (folder) => {
      const resolved = await realpath(path.resolve(folder));
      if (!(await stat(resolved)).isDirectory()) throw new Error("请选择文件夹。");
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
    if (!(await stat(safePath)).isFile()) throw new Error("附件路径必须指向一个文件。");
    return safePath;
  }

  private async resolveInside(filePath: string, mustExist: boolean): Promise<string> {
    if (!path.isAbsolute(filePath)) throw new Error("文件路径必须是绝对路径。");
    const candidate = path.resolve(filePath);
    if (!this.roots.some((root) => isInside(root, candidate))) throw new Error("文件路径超出当前工作空间。");

    if (mustExist) {
      const actual = await realpath(candidate);
      if (!this.roots.some((root) => isInside(root, actual))) throw new Error("解析后的文件路径超出当前工作空间。");
      return actual;
    }

    const parent = await realpath(path.dirname(candidate));
    if (!this.roots.some((root) => isInside(root, parent))) throw new Error("目标目录超出当前工作空间。");
    try {
      const actual = await realpath(candidate);
      if (!this.roots.some((root) => isInside(root, actual))) throw new Error("目标路径超出当前工作空间。");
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
