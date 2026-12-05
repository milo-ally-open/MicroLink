import type { PersistedAppData } from "../../../shared/contracts/application";
import type { ApplicationStateRepository } from "../ports/ApplicationStateRepository";
import type { WorkspaceFolderAssociation } from "../../../shared/contracts/workspace";

/** Owns persisted GUI state and exposes workspace folder lookup to application adapters. */
export class ApplicationDataApplicationService {
  private readonly repository: ApplicationStateRepository;

  constructor(repository: ApplicationStateRepository) { this.repository = repository; }

  load(): PersistedAppData | null {
    return this.repository.loadAppData();
  }

  save(data: PersistedAppData): void {
    if (!data || !Array.isArray(data.workspaces) || !Array.isArray(data.conversations) ||
        !data.userProfile || typeof data.userProfile.name !== "string" || typeof data.userProfile.avatar !== "string") {
      throw new Error("Invalid application state; nothing was saved.");
    }
    this.repository.saveAppData(data);
  }

  getWorkspaceFolders(workspaceId: string): string[] | null {
    return this.repository.getWorkspaceFolders(workspaceId);
  }

  getWorkspaceFolderAssociations(workspaceId: string): WorkspaceFolderAssociation[] | null {
    return this.repository.getWorkspaceFolderAssociations(workspaceId);
  }

  getWorkspaceRoots(): string[] {
    return this.repository.getWorkspaceRoots();
  }
}
