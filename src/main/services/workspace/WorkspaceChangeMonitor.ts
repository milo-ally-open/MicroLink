import chokidar, { type FSWatcher } from "chokidar";
import { createPatch } from "diff";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { WorkspaceFileChange, WorkspaceFileChangeKind, WorkspaceWatchTarget } from "../../../shared/contracts/workspace";

const MAX_DIFF_FILE_BYTES = 256 * 1024;
const MAX_DIFF_CACHE_BYTES = 16 * 1024 * 1024;
const MAX_PATCH_CHARS = 64 * 1024;
const MAX_PENDING_CHANGES = 2048;
const TEXT_EXTENSIONS = new Set([
  ".txt", ".md", ".mdx", ".markdown", ".json", ".jsonc", ".jsonl", ".yaml", ".yml", ".toml", ".ini", ".csv", ".tsv", ".log",
  ".py", ".js", ".jsx", ".mjs", ".ts", ".tsx", ".html", ".css", ".scss", ".sql", ".sh", ".ps1", ".xml", ".ipynb", ".tex",
  ".java", ".go", ".rs", ".c", ".h", ".cpp", ".cs", ".rb", ".php", ".swift", ".kt", ".vue", ".svelte", ".astro", ".r", ".jl",
  ".lua", ".diff", ".patch",
]);

interface TextSnapshot {
  content: string;
  bytes: number;
}

interface WatchDirectory {
  folderIndex: number;
  absolutePath: string;
}

interface PendingChange {
  kind: WorkspaceFileChangeKind;
  absolutePath: string;
  root: string;
  folderIndex: number;
}

interface WatchState {
  roots: string[];
  watcher: FSWatcher;
  listener: (change: Omit<WorkspaceFileChange, "workspaceId">) => void;
  pending: Map<string, PendingChange>;
  overflowFolders: Set<number>;
  timer: ReturnType<typeof setTimeout> | null;
  flushing: boolean;
  closed: boolean;
}

function pathKey(value: string): string {
  const normalized = path.resolve(value);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function relativePath(root: string, file: string): string | null {
  const relative = path.relative(root, file);
  if (relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join("/");
}

/**
 * Watches only directories requested by the workbench. Each subscription gets
 * bounded, direct-entry watches; the monitor never crawls an entire workspace.
 * Text snapshots are retained only for files already opened in the workbench.
 */
export class WorkspaceChangeMonitor {
  private readonly states = new Map<string, WatchState>();
  private readonly snapshots = new Map<string, TextSnapshot>();
  private snapshotBytes = 0;

  async watchWorkspace(
    subscriptionId: string,
    folders: string[],
    targets: WorkspaceWatchTarget[],
    listener: (change: Omit<WorkspaceFileChange, "workspaceId">) => void
  ): Promise<() => void> {
    const roots = await Promise.all(folders.map(async (folder) => {
      const root = await realpath(path.resolve(folder));
      if (!(await stat(root)).isDirectory()) throw new Error("A linked workspace folder is no longer available.");
      return root;
    }));
    const normalizedTargets = new Map<string, WatchDirectory>();
    for (let offset = 0; offset < targets.length; offset += 32) {
      const batch = targets.slice(offset, offset + 32);
      const resolved = await Promise.all(batch.map(async (target): Promise<WatchDirectory | null> => {
        const root = roots[target.folderIndex];
        if (!root) return null;
        try {
          const absolutePath = await realpath(path.resolve(root, target.relativePath));
          const relative = path.relative(root, absolutePath);
          if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
          if (!(await stat(absolutePath)).isDirectory()) return null;
          return { folderIndex: target.folderIndex, absolutePath };
        } catch { return null; }
      }));
      for (const target of resolved) if (target) normalizedTargets.set(pathKey(target.absolutePath), target);
    }
    if (!normalizedTargets.size) throw new Error("There are no valid workspace directories to monitor.");

    const previous = this.states.get(subscriptionId);
    if (previous) {
      this.states.delete(subscriptionId);
      await this.closeState(previous);
    }
    const state = this.createState(roots, [...normalizedTargets.values()], listener);
    this.states.set(subscriptionId, state);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.states.get(subscriptionId) !== state) return;
      this.states.delete(subscriptionId);
      void this.closeState(state);
    };
  }

  rememberTextFile(filePath: string, content: string): void {
    const key = pathKey(filePath);
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > MAX_DIFF_FILE_BYTES) {
      this.deleteSnapshot(key);
      return;
    }
    this.deleteSnapshot(key);
    while (this.snapshotBytes + bytes > MAX_DIFF_CACHE_BYTES && this.snapshots.size) {
      const oldestKey = this.snapshots.keys().next().value;
      if (oldestKey === undefined) break;
      this.deleteSnapshot(oldestKey);
    }
    this.snapshots.set(key, { content, bytes });
    this.snapshotBytes += bytes;
  }

  dispose(): void {
    for (const state of this.states.values()) void this.closeState(state);
    this.states.clear();
    this.snapshots.clear();
    this.snapshotBytes = 0;
  }

  private createState(
    roots: string[],
    targets: WatchDirectory[],
    listener: WatchState["listener"]
  ): WatchState {
    const usePolling = roots.some((root) => /^\/mnt\/[a-z]\//i.test(root) || root.startsWith("\\\\"));
    const targetPaths = targets.map((target) => target.absolutePath);
    const state: WatchState = {
      roots,
      watcher: chokidar.watch(targetPaths, {
        ignoreInitial: true,
        followSymlinks: false,
        depth: 0,
        usePolling,
        interval: 1200,
        binaryInterval: 3000,
        atomic: 250,
      }),
      listener,
      pending: new Map(),
      overflowFolders: new Set(),
      timer: null,
      flushing: false,
      closed: false,
    };
    state.watcher.on("all", (event, changedPath) => {
      const kinds: Record<string, WorkspaceFileChangeKind> = {
        add: "add", change: "change", unlink: "unlink", addDir: "addDir", unlinkDir: "unlinkDir",
      };
      const kind = kinds[event];
      if (!kind || state.closed) return;
      const absolutePath = path.resolve(changedPath);
      const root = roots.filter((entry) => relativePath(entry, absolutePath) !== null).sort((a, b) => b.length - a.length)[0];
      if (!root) return;
      const folderIndex = roots.indexOf(root);
      const key = pathKey(absolutePath);
      if (state.pending.size >= MAX_PENDING_CHANGES && !state.pending.has(key)) {
        for (const pending of state.pending.values()) state.overflowFolders.add(pending.folderIndex);
        state.pending.clear();
        state.overflowFolders.add(folderIndex);
      } else if (state.overflowFolders.has(folderIndex)) {
        return;
      } else {
        state.pending.set(key, { kind, absolutePath, root, folderIndex });
      }
      if (state.timer) return;
      state.timer = setTimeout(() => void this.flushChanges(state).catch((error: unknown) => console.warn("[VibeStudio] Workspace change processing failed.", error)), 100);
    });
    state.watcher.on("error", (error) => console.warn("[VibeStudio] Workspace file watcher error.", error));
    return state;
  }

  private async flushChanges(state: WatchState): Promise<void> {
    state.timer = null;
    if (state.closed || state.flushing) return;
    state.flushing = true;
    const changes = [...state.pending.values()];
    const overflowFolders = [...state.overflowFolders];
    state.pending.clear();
    state.overflowFolders.clear();
    try {
      for (let index = 0; index < changes.length; index += 16) {
        if (state.closed) return;
        await Promise.all(changes.slice(index, index + 16).map((change) => this.publishChange(state, change)));
        // Yield between bounded batches so file activity cannot starve Electron's main loop.
        if (index + 16 < changes.length) await new Promise<void>((resolve) => setImmediate(resolve));
      }
      for (const folderIndex of overflowFolders) {
        if (state.closed) return;
        this.notify(state, { folderIndex, relativePath: "", kind: "change", size: 0, modifiedAt: Date.now() });
      }
    } finally {
      state.flushing = false;
      if ((state.pending.size || state.overflowFolders.size) && !state.timer && !state.closed) {
        state.timer = setTimeout(() => void this.flushChanges(state).catch((error: unknown) => console.warn("[VibeStudio] Workspace change processing failed.", error)), 0);
      }
    }
  }

  private async publishChange(state: WatchState, change: PendingChange): Promise<void> {
    const relative = relativePath(change.root, change.absolutePath);
    if (relative === null) return;
    let size = 0;
    let modifiedAt = Date.now();
    let patch: string | undefined;
    const snapshotKey = pathKey(change.absolutePath);
    if (change.kind === "unlink" || change.kind === "unlinkDir") {
      this.deleteSnapshot(snapshotKey);
    } else {
      try {
        const metadata = await stat(change.absolutePath);
        size = metadata.isFile() ? metadata.size : 0;
        modifiedAt = metadata.mtimeMs;
        const previous = metadata.isFile() && size <= MAX_DIFF_FILE_BYTES && TEXT_EXTENSIONS.has(path.extname(relative).toLowerCase())
          ? this.snapshots.get(snapshotKey)
          : undefined;
        if (previous) {
          const bytes = await readFile(change.absolutePath);
          if (bytes.length <= MAX_DIFF_FILE_BYTES && !bytes.includes(0)) {
            try {
              const current = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
              if (previous.content !== current) {
                const unifiedPatch = await new Promise<string | undefined>((resolve) => {
                  createPatch(relative, previous.content, current, "previous", "current", {
                    context: 3,
                    timeout: 50,
                    callback: resolve,
                  });
                });
                if (unifiedPatch && unifiedPatch.length <= MAX_PATCH_CHARS) patch = unifiedPatch;
              }
              this.rememberTextFile(change.absolutePath, current);
            } catch {
              this.deleteSnapshot(snapshotKey);
            }
          } else {
            this.deleteSnapshot(snapshotKey);
          }
        }
      } catch {
        // The entry may have been removed between the watcher notification and stat.
        this.deleteSnapshot(snapshotKey);
      }
    }
    if (state.closed) return;
    this.notify(state, {
      folderIndex: change.folderIndex,
      relativePath: relative,
      kind: change.kind,
      size,
      modifiedAt,
      ...(patch ? { patch } : {}),
    });
  }

  private notify(state: WatchState, change: Omit<WorkspaceFileChange, "workspaceId">): void {
    if (state.closed) return;
    try {
      state.listener(change);
    } catch (error) {
      console.warn("[VibeStudio] Workspace change listener failed.", error);
    }
  }

  private deleteSnapshot(key: string): void {
    const snapshot = this.snapshots.get(key);
    if (!snapshot) return;
    this.snapshotBytes -= snapshot.bytes;
    this.snapshots.delete(key);
  }

  private async closeState(state: WatchState): Promise<void> {
    if (state.closed) return;
    state.closed = true;
    if (state.timer) clearTimeout(state.timer);
    state.timer = null;
    state.pending.clear();
    state.overflowFolders.clear();
    await state.watcher.close().catch((error: unknown) => console.warn("[VibeStudio] Unable to close workspace file watcher.", error));
  }
}
