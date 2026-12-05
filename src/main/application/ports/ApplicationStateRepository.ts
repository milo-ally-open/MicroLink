import type { PersistedAppData } from "../../../shared/contracts/application";
import type { WorkspaceFolderAssociation } from "../../../shared/contracts/workspace";

export interface AgentSettingsSnapshot {
  initialized: boolean;
  settings: unknown;
  workspacePath: string;
}

/** Persistence boundary for renderer state and local Harness/Agent configuration. */
export interface ApplicationStateRepository {
  loadAppData(): PersistedAppData | null;
  saveAppData(data: PersistedAppData): void;
  loadAgentSettings(): AgentSettingsSnapshot;
  saveAgentSettings(settings: unknown, workspacePath: string): void;
  getWorkspaceFolders(workspaceId: string): string[] | null;
  getWorkspaceFolderAssociations(workspaceId: string): WorkspaceFolderAssociation[] | null;
  getWorkspaceRoots(): string[];
  close(): void;
}
