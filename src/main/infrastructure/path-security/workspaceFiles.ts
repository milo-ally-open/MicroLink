import { realpath } from "node:fs/promises";
import path from "node:path";

/** True only for a strict child of `root`; the root itself and `..` are rejected. */
export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return Boolean(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Resolves a renderer-supplied path to a real file inside one of `roots`. A
 * relative path is tried under every root, because a message may name a file by
 * its workspace-relative path. Symlinks are followed before the containment
 * check, so a link cannot escape the workspace.
 */
export async function resolveWorkspaceFile(roots: string[], requestedPath: string): Promise<string | null> {
  if (typeof requestedPath !== "string" || !requestedPath.trim() || !roots.length) return null;
  const candidates = path.isAbsolute(requestedPath)
    ? [requestedPath]
    : roots.map((root) => path.resolve(root, requestedPath));
  for (const candidate of candidates) {
    try {
      const file = await realpath(candidate);
      for (const root of roots) {
        const realRoot = await realpath(root).catch(() => root);
        if (isInside(realRoot, file)) return file;
      }
    } catch { /* try the next base */ }
  }
  return null;
}
