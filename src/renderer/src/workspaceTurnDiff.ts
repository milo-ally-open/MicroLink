import { createPatch } from "diff";
import type { WorkspaceFileEntry } from "@shared/contracts/workspace";

export interface WorkspaceSnapshotFile {
  folderIndex: number;
  path: string;
  kind: WorkspaceFileEntry["kind"];
  size: number;
  modifiedAt: number;
  content?: string;
}

export interface WorkspaceSnapshot {
  workspaceId: string;
  files: WorkspaceSnapshotFile[];
}

export interface TurnChangedFile {
  folderIndex: number;
  path: string;
  status: "added" | "modified" | "deleted";
  additions: number;
  deletions: number;
  patch?: string;
}

const MAX_FILES = 3000;
const MAX_DEPTH = 12;
const MAX_TEXT_FILE_BYTES = 128 * 1024;
const MAX_SNAPSHOT_TEXT_BYTES = 8 * 1024 * 1024;
const MAX_PATCH_CHARS = 96 * 1024;
const MAX_TOTAL_PATCH_CHARS = 2 * 1024 * 1024;

export async function captureWorkspaceSnapshot(workspaceId: string, folderCount: number): Promise<WorkspaceSnapshot> {
  const files: WorkspaceSnapshotFile[] = [];
  const directories = Array.from({ length: folderCount }, (_, folderIndex) => ({ folderIndex, path: "", depth: 0 }));
  while (directories.length && files.length < MAX_FILES) {
    const current = directories.shift()!;
    let entries: WorkspaceFileEntry[];
    try { entries = await window.core.listWorkspaceDirectory(workspaceId, current.folderIndex, current.path); }
    catch { continue; }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) break;
      if (entry.kind === "directory") {
        if (current.depth < MAX_DEPTH) directories.push({ folderIndex: current.folderIndex, path: entry.relativePath, depth: current.depth + 1 });
        continue;
      }
      files.push({ folderIndex: current.folderIndex, path: entry.relativePath, kind: entry.kind, size: entry.size, modifiedAt: entry.modifiedAt });
    }
  }

  let reservedTextBytes = 0;
  const textFiles = files.filter((file) => {
    if (file.kind !== "text" || file.size > MAX_TEXT_FILE_BYTES || reservedTextBytes + file.size > MAX_SNAPSHOT_TEXT_BYTES) return false;
    reservedTextBytes += file.size;
    return true;
  });
  for (let offset = 0; offset < textFiles.length; offset += 16) {
    await Promise.all(textFiles.slice(offset, offset + 16).map(async (file) => {
      try {
        const result = await window.core.readWorkspaceTextFile(workspaceId, file.folderIndex, file.path);
        if (new TextEncoder().encode(result.content).byteLength <= MAX_TEXT_FILE_BYTES) file.content = result.content;
      } catch { /* Binary, removed, or unreadable entries remain visible as file metadata. */ }
    }));
  }
  return { workspaceId, files };
}

export function compareWorkspaceSnapshots(before: WorkspaceSnapshot, after: WorkspaceSnapshot): TurnChangedFile[] {
  const key = (file: WorkspaceSnapshotFile) => `${file.folderIndex}\0${file.path}`;
  const oldFiles = new Map(before.files.map((file) => [key(file), file]));
  const newFiles = new Map(after.files.map((file) => [key(file), file]));
  const changes: TurnChangedFile[] = [];
  let remainingPatchChars = MAX_TOTAL_PATCH_CHARS;
  for (const id of new Set([...oldFiles.keys(), ...newFiles.keys()])) {
    const oldFile = oldFiles.get(id);
    const newFile = newFiles.get(id);
    const status = !oldFile ? "added" : !newFile ? "deleted"
      : oldFile.size !== newFile.size || oldFile.modifiedAt !== newFile.modifiedAt || oldFile.content !== newFile.content ? "modified" : null;
    if (!status) continue;
    const path = newFile?.path ?? oldFile!.path;
    const folderIndex = newFile?.folderIndex ?? oldFile!.folderIndex;
    const oldText = oldFile?.content ?? "";
    const newText = newFile?.content ?? "";
    const patch = (!oldFile || oldFile.content !== undefined) && (!newFile || newFile.content !== undefined)
      ? createPatch(path, oldText, newText, "before", "after", { context: 3 })
      : undefined;
    const additions = patch ? patch.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++")).length : 0;
    const deletions = patch ? patch.split("\n").filter((line) => line.startsWith("-") && !line.startsWith("---")).length : 0;
    const storedPatch = patch && patch.length <= MAX_PATCH_CHARS && patch.length <= remainingPatchChars ? patch : undefined;
    if (storedPatch) remainingPatchChars -= storedPatch.length;
    changes.push({ folderIndex, path, status, additions, deletions, ...(storedPatch ? { patch: storedPatch } : {}) });
  }
  return changes.sort((left, right) => left.path.localeCompare(right.path, undefined, { numeric: true, sensitivity: "base" }));
}
