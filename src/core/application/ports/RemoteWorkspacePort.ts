import type { RemoteConnectionInput, RemoteConnectionProfile, RemoteConnectionTestResult, RemoteDirectoryListing } from "../../../shared/contracts/workspace";

/** SSH/SFTP implementation port used by Core remote-workspace use cases. */
export interface RemoteWorkspacePort {
  listConnections(): RemoteConnectionProfile[];
  testConnection(input: RemoteConnectionInput, trustedFingerprint?: string): Promise<RemoteConnectionTestResult>;
  saveConnection(input: RemoteConnectionInput, trustedFingerprint: string): RemoteConnectionProfile;
  deleteConnection(connectionId: string): void;
  browseDirectory(connectionId: string, remotePath: string): Promise<RemoteDirectoryListing>;
}
