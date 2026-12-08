import type { ApplicationDataCommand, PersistedAppData } from "../../../shared/contracts/application";
import type { ApplicationDataRepository, WorkspaceFolderLookupPort } from "../ports/ApplicationStateRepository";
import type { ApplicationDataPort } from "../ports/ApplicationDataPort";
import type { WorkspaceFolderAssociation } from "../../../shared/contracts/workspace";

/** Owns persisted GUI state and exposes workspace folder lookup to application adapters. */
export class ApplicationDataApplicationService implements ApplicationDataPort {
  private readonly repository: ApplicationDataRepository;
  private readonly workspaceFolders: WorkspaceFolderLookupPort;
  private loaded = false;
  private state: PersistedAppData | null = null;

  constructor(repository: ApplicationDataRepository, workspaceFolders: WorkspaceFolderLookupPort) {
    this.repository = repository;
    this.workspaceFolders = workspaceFolders;
  }

  load(): PersistedAppData | null {
    if (!this.loaded) {
      this.state = this.repository.loadAppData();
      this.loaded = true;
    }
    return this.state;
  }

  execute(command: ApplicationDataCommand): PersistedAppData {
    const current = this.load();
    let next: PersistedAppData;
    if (command.type === "initialize") {
      if (current) return current;
      this.assertValid(command.data);
      next = command.data;
    } else {
      if (!current) throw new Error("Application data has not been initialized.");
      switch (command.type) {
        case "mutate-workspaces":
          {
            const workspacesById = new Map(current.workspaces.flatMap((workspace) =>
              workspace && typeof workspace === "object" && typeof (workspace as { id?: unknown }).id === "string"
                ? [[(workspace as { id: string }).id, workspace] as const] : []));
            for (const id of command.deleteIds) workspacesById.delete(id);
            for (const workspace of command.upsert) {
              if (!workspace || typeof workspace !== "object" || typeof (workspace as { id?: unknown }).id !== "string") throw new Error("Invalid workspace update.");
              workspacesById.set((workspace as { id: string }).id, workspace);
            }
            const workspaces = [...workspacesById.values()];
            const workspaceIds = new Set(workspacesById.keys());
            const fallbackId = workspaces.find((workspace) => workspace && typeof workspace === "object" && typeof (workspace as { id?: unknown }).id === "string") as { id: string } | undefined;
            const conversations = current.conversations.map((value) => {
              const conversation = value as { workspaceId?: unknown };
              return !workspaceIds.has(String(conversation?.workspaceId)) && fallbackId
                ? { ...conversation, workspaceId: fallbackId.id }
                : value;
            });
            next = { ...current, workspaces, conversations };
          }
          break;
        case "mutate-conversations":
          {
            const conversationsById = new Map(current.conversations.flatMap((conversation) =>
              conversation && typeof conversation === "object" && typeof (conversation as { id?: unknown }).id === "string"
                ? [[(conversation as { id: string }).id, conversation] as const] : []));
            for (const id of command.deleteIds) conversationsById.delete(id);
            for (const conversation of command.upsert) {
              if (!conversation || typeof conversation !== "object" || typeof (conversation as { id?: unknown }).id !== "string") throw new Error("Invalid conversation update.");
              conversationsById.set((conversation as { id: string }).id, conversation);
            }
            next = { ...current, conversations: [...conversationsById.values()] };
          }
          break;
        case "set-user-profile":
          if (!command.userProfile || typeof command.userProfile.name !== "string" || typeof command.userProfile.avatar !== "string") throw new Error("Invalid user profile update.");
          next = { ...current, userProfile: command.userProfile };
          break;
        case "set-language":
          if (!["zh-CN", "ja", "en"].includes(command.language)) throw new Error("Invalid language update.");
          next = { ...current, language: command.language };
          break;
        default:
          throw new Error("Unsupported application data command.");
      }
    }
    this.repository.saveAppData(next);
    this.state = next;
    this.loaded = true;
    return next;
  }

  private assertValid(data: PersistedAppData): void {
    if (!data || !Array.isArray(data.workspaces) || !Array.isArray(data.conversations) ||
        !data.userProfile || typeof data.userProfile.name !== "string" || typeof data.userProfile.avatar !== "string" ||
        !["zh-CN", "ja", "en"].includes(data.language)) {
      throw new Error("Invalid application state; nothing was saved.");
    }
  }

  getWorkspaceFolders(workspaceId: string): string[] | null {
    return this.workspaceFolders.getWorkspaceFolders(workspaceId);
  }

  getWorkspaceFolderAssociations(workspaceId: string): WorkspaceFolderAssociation[] | null {
    return this.workspaceFolders.getWorkspaceFolderAssociations(workspaceId);
  }

  getWorkspaceRoots(): string[] {
    return this.workspaceFolders.getWorkspaceRoots();
  }
}
