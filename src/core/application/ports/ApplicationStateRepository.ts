import type { PersistedAppData } from "../../../shared/contracts/application";
import type { WorkspaceFolderAssociation } from "../../../shared/contracts/workspace";

export interface AgentSettingsSnapshot {
  initialized: boolean;
  settings: unknown;
  workspacePath: string;
}

/** Durable repository for user-visible application data. */
export interface ApplicationDataRepository {
  loadAppData(): PersistedAppData | null;
  saveAppData(data: PersistedAppData): void;
}

/** Durable repository for local Harness and Agent configuration. */
export interface AgentSettingsRepository {
  loadAgentSettings(): AgentSettingsSnapshot;
  saveAgentSettings(settings: unknown, workspacePath: string): void;
}

/** Read-only workspace location lookup used by filesystem and Harness adapters. */
export interface WorkspaceFolderLookupPort {
  getWorkspaceFolders(workspaceId: string): string[] | null;
  getWorkspaceFolderAssociations(workspaceId: string): WorkspaceFolderAssociation[] | null;
  getWorkspaceRoots(): string[];
}
