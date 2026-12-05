import { statSync } from "node:fs";
import path from "node:path";

/** Resolve a real directory for child processes when Electron returns an app.asar path. */
export function resolveApplicationWorkingDirectory(applicationPath: string): string {
  const resolvedPath = path.resolve(applicationPath);
  // Electron treats app.asar as a virtual directory even though it is a file
  // on disk. Never use that archive mount point as a child process cwd.
  if (path.extname(resolvedPath).toLowerCase() === ".asar") {
    const parent = path.dirname(resolvedPath);
    if (isDirectory(parent)) return parent;
  }

  if (isDirectory(resolvedPath)) return resolvedPath;

  const parent = path.dirname(resolvedPath);
  if (isDirectory(parent)) return path.resolve(parent);

  return process.cwd();
}

function isDirectory(candidate: string): boolean {
  try {
    return statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}
