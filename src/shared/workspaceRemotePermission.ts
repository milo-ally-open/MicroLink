const REMOTE_PERMISSION_PREFIX = "vibestudio-ssh://";

/** Stable, non-secret permission key for a remote folder association. */
export function remoteFolderPermissionKey(connectionId: string, remotePath: string): string {
  return `${REMOTE_PERMISSION_PREFIX}${encodeURIComponent(connectionId)}${normalizeRemotePath(remotePath)}`;
}

/** Whether a remote target falls under one of the Agent's explicitly read-only remote folders. */
export function isRemoteWorkspacePathReadOnly(readOnlyFolders: readonly string[], connectionId: string, remotePath: string): boolean {
  const target = normalizeRemotePath(remotePath);
  const prefix = `${REMOTE_PERMISSION_PREFIX}${encodeURIComponent(connectionId)}`;
  return readOnlyFolders.some((entry) => {
    if (!entry.startsWith(prefix)) return false;
    const root = normalizeRemotePath(entry.slice(prefix.length));
    return target === root || target.startsWith(root.endsWith("/") ? root : `${root}/`);
  });
}

function normalizeRemotePath(value: string): string {
  const segments: string[] = [];
  for (const segment of value.replace(/\\/g, "/").split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  return `/${segments.join("/")}`;
}
