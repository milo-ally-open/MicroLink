import { ipcMain } from "electron";
import { IPC } from "../../shared/ipc";
import type { RemoteAuthMethod, RemoteConnectionInput } from "../../shared/contracts/workspace";
import type { RemoteWorkspaceService } from "../infrastructure/RemoteWorkspaceService";

const AUTH_METHODS = new Set<RemoteAuthMethod>(["password", "private-key", "ssh-agent"]);

export function registerRemoteWorkspaceIpcHandlers(remote: RemoteWorkspaceService): void {
  ipcMain.handle(IPC.remoteConnectionsList, () => remote.listConnections());
  ipcMain.handle(IPC.remoteConnectionTest, (_event, value, fingerprint) => {
    if (fingerprint !== undefined && (typeof fingerprint !== "string" || fingerprint.length > 160)) throw new Error("Invalid host fingerprint.");
    return remote.testConnection(requireInput(value), fingerprint as string | undefined);
  });
  ipcMain.handle(IPC.remoteConnectionSave, (_event, value, fingerprint) => {
    if (typeof fingerprint !== "string" || fingerprint.length > 160) throw new Error("Invalid host fingerprint.");
    return remote.saveConnection(requireInput(value), fingerprint);
  });
  ipcMain.handle(IPC.remoteConnectionDelete, (_event, connectionId) => remote.deleteConnection(requireId(connectionId)));
  ipcMain.handle(IPC.remoteDirectoryBrowse, (_event, connectionId, remotePath) => {
    if (typeof remotePath !== "string" || remotePath.length > 4096) throw new Error("Invalid remote directory path.");
    return remote.browseDirectory(requireId(connectionId), remotePath);
  });
}

function requireInput(value: unknown): RemoteConnectionInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid remote connection details.");
  const input = value as Record<string, unknown>;
  if (typeof input.name !== "string" || input.name.length > 80 || typeof input.host !== "string" || input.host.length > 255 ||
    !Number.isInteger(input.port) || (input.port as number) < 1 || (input.port as number) > 65535 ||
    typeof input.username !== "string" || input.username.length > 128 || typeof input.authMethod !== "string" || !AUTH_METHODS.has(input.authMethod as RemoteAuthMethod)) {
    throw new Error("Invalid remote connection details.");
  }
  for (const key of ["password", "privateKey", "passphrase", "identityFile", "id"] as const) {
    const maxLength = key === "privateKey" ? 100_000 : key === "identityFile" ? 4096 : 4096;
    if (input[key] !== undefined && (typeof input[key] !== "string" || (input[key] as string).length > maxLength)) throw new Error("Invalid remote authentication details.");
  }
  return input as unknown as RemoteConnectionInput;
}

function requireId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(value)) throw new Error("Invalid remote connection ID.");
  return value;
}
