import type { PersistedAppData } from "../../shared/contracts/application";
import type { WorkspaceFolderAssociation } from "../../shared/contracts/workspace";
import type { AgentSettingsRepository, AgentSettingsSnapshot, ApplicationDataRepository, WorkspaceFolderLookupPort } from "../../core/application/ports/ApplicationStateRepository";
import { SqliteDatabase } from "./SqliteDatabase";

/** SQLite-backed application-state persistence adapter. */
export class SqliteApplicationStateRepository implements ApplicationDataRepository, AgentSettingsRepository, WorkspaceFolderLookupPort {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  loadAppData(): PersistedAppData | null { return this.database.loadAppData(); }
  saveAppData(data: PersistedAppData): void { this.database.saveAppData(data); }
  loadAgentSettings(): AgentSettingsSnapshot { return this.database.loadAgentSettings(); }
  saveAgentSettings(settings: unknown, workspacePath: string): void { this.database.saveAgentSettings(settings, workspacePath); }

  getWorkspaceFolders(workspaceId: string): string[] | null {
    const workspace = this.database.loadAppData()?.workspaces.find((value) =>
      value !== null && typeof value === "object" && !Array.isArray(value) && (value as { id?: unknown }).id === workspaceId
    ) as { folders?: unknown } | undefined;
    return Array.isArray(workspace?.folders) ? workspace.folders.filter((folder): folder is string => typeof folder === "string") : null;
  }

  getWorkspaceFolderAssociations(workspaceId: string): WorkspaceFolderAssociation[] | null {
    const workspace = this.database.loadAppData()?.workspaces.find((value) =>
      value !== null && typeof value === "object" && !Array.isArray(value) && (value as { id?: unknown }).id === workspaceId
    ) as { folderAssociations?: unknown; folders?: unknown } | undefined;
    if (!workspace) return null;
    if (Array.isArray(workspace.folderAssociations)) return workspace.folderAssociations as WorkspaceFolderAssociation[];
    return Array.isArray(workspace.folders)
      ? workspace.folders.filter((folder): folder is string => typeof folder === "string").map((folder, index) => ({ id: `local-${index}`, kind: "local", path: folder }))
      : [];
  }

  getWorkspaceRoots(): string[] {
    const rows = this.database.connection.prepare("SELECT folders_json AS foldersJson FROM app_workspaces").all() as Array<{ foldersJson?: unknown }>;
    const roots = new Set<string>();
    for (const row of rows) {
      try {
        const folders: unknown = JSON.parse(String(row.foldersJson ?? "[]"));
        if (Array.isArray(folders)) for (const folder of folders) if (typeof folder === "string" && folder.trim()) roots.add(folder);
      } catch { /* malformed legacy folder state is ignored */ }
    }
    return [...roots];
  }

  close(): void { this.database.close(); }
}
