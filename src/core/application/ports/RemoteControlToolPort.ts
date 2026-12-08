import type { RemoteConnectionProfile } from "../../../shared/contracts/workspace";

/** Guarded remote capabilities exposed to the isolated MCP Host. */
export interface RemoteControlToolPort {
  listConnections(): RemoteConnectionProfile[];
  listDirectory(workspaceId: string, connectionId: string, remotePath: string): Promise<unknown[]>;
  readFile(workspaceId: string, connectionId: string, remotePath: string): Promise<{ content: string; modifiedAt: number; revision: string }>;
  writeFile(workspaceId: string, connectionId: string, remotePath: string, content: string): Promise<{ modifiedAt: number; revision: string }>;
  executeCommand(workspaceId: string, connectionId: string, cwd: string, command: string): Promise<{ exitCode: number | null; stdout: string; stderr: string; outputTruncated: boolean }>;
  assertPathLinked(workspaceId: string, connectionId: string, remotePath: string): void;
}
