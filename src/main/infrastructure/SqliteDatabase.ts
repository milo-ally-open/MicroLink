import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppLanguage, PersistedAppData } from "../../shared/contracts/application";

const DEFAULT_APP_DATA: PersistedAppData = {
  workspaces: [],
  conversations: [],
  userProfile: { name: "本机用户", avatar: "" },
  language: "zh-CN"
};

const CURRENT_SCHEMA_VERSION = 2;

function isLanguage(value: unknown): value is AppLanguage {
  return value === "zh-CN" || value === "ja" || value === "en";
}

function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function parseJson(value: unknown, fallback: unknown): any {
  if (typeof value !== "string") return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

/** The renderer's durable application state lives here; files are reserved for attachments and auth profiles. */
export class SqliteDatabase {
  private readonly database: DatabaseSync;
  readonly connection: DatabaseSync;

  constructor(userDataPath: string) {
    mkdirSync(userDataPath, { recursive: true });
    const databasePath = path.join(userDataPath, "vibestudio.sqlite3");
    const legacyDatabasePath = [path.join(userDataPath, "microlink.sqlite3"), path.join(userDataPath, "tongpin.sqlite3")].find((candidate) => existsSync(candidate));
    if (!existsSync(databasePath) && legacyDatabasePath) {
      const legacyDatabase = new DatabaseSync(legacyDatabasePath);
      try {
        const checkpoint = legacyDatabase.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | undefined;
        if (checkpoint?.busy) throw new Error("The previous application database is still in use; close other Vibe Studio windows and retry.");
      }
      finally { legacyDatabase.close(); }
      copyFileSync(legacyDatabasePath, databasePath);
    }
    this.database = new DatabaseSync(databasePath);
    this.connection = this.database;
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
    `);
    const currentVersion = this.database.prepare("PRAGMA user_version").get() as { user_version?: number };
    if ((currentVersion.user_version ?? 0) > CURRENT_SCHEMA_VERSION) {
      this.database.close();
      throw new Error(`Vibe Studio database schema ${currentVersion.user_version} is newer than this application supports.`);
    }
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.exec(`
      CREATE TABLE IF NOT EXISTS app_workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        folders_json TEXT NOT NULL,
        folder_associations_json TEXT,
        member_agent_ids_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_conversations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        title TEXT NOT NULL,
        title_manually_set INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        agent_ids_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES app_conversations(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        UNIQUE(conversation_id, position)
      );
      CREATE TABLE IF NOT EXISTS app_user_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        name TEXT NOT NULL,
        avatar TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS app_preferences (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS acp_agent_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        agents_json TEXT NOT NULL,
        workspace_path TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS workspace_todos (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('open', 'in_progress', 'done')),
        claimed_by_agent_id TEXT,
        created_by_agent_id TEXT NOT NULL,
        updated_by_agent_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS workspace_todos_by_workspace ON workspace_todos(workspace_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS workspace_todo_audit (
        event_id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        todo_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        actor_agent_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS workspace_todo_audit_by_todo ON workspace_todo_audit(workspace_id, todo_id, at);
      CREATE TABLE IF NOT EXISTS remote_connections (
        id TEXT PRIMARY KEY,
        profile_json TEXT NOT NULL,
        encrypted_secret BLOB
      );
    `);
      const workspaceColumns = this.database.prepare("PRAGMA table_info(app_workspaces)").all() as Array<{ name?: string }>;
      if (!workspaceColumns.some((column) => column.name === "member_agent_ids_json")) {
        this.database.exec("ALTER TABLE app_workspaces ADD COLUMN member_agent_ids_json TEXT");
      }
      if (!workspaceColumns.some((column) => column.name === "folder_associations_json")) {
        this.database.exec("ALTER TABLE app_workspaces ADD COLUMN folder_associations_json TEXT");
      }
      const todoColumns = this.database.prepare("PRAGMA table_info(workspace_todos)").all() as Array<{ name?: string }>;
      if (!todoColumns.some((column) => column.name === "claimed_by_agent_id")) {
        this.database.exec("ALTER TABLE workspace_todos ADD COLUMN claimed_by_agent_id TEXT");
      }
      this.database.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}; COMMIT;`);
    } catch (error) {
      this.database.exec("ROLLBACK");
      this.database.close();
      throw error;
    }
  }

  loadAppData(): PersistedAppData | null {
    const marker = this.database.prepare("SELECT value FROM app_preferences WHERE key = 'app-data-initialized'").get() as { value?: string } | undefined;
    if (marker?.value !== "1") return null;

    const workspaces = this.database.prepare("SELECT id, name, description, folders_json AS foldersJson, folder_associations_json AS folderAssociationsJson, member_agent_ids_json AS memberAgentIdsJson, created_at AS createdAt, updated_at AS updatedAt FROM app_workspaces ORDER BY rowid").all() as Array<Record<string, unknown>>;
    const conversations = this.database.prepare("SELECT id, workspace_id AS workspaceId, title, title_manually_set AS titleManuallySet, created_at AS createdAt, updated_at AS updatedAt, agent_ids_json AS agentIdsJson FROM app_conversations ORDER BY updated_at DESC").all() as Array<Record<string, unknown>>;
    const messages = this.database.prepare("SELECT conversation_id AS conversationId, payload_json AS payloadJson FROM app_messages ORDER BY conversation_id, position").all() as Array<{ conversationId: string; payloadJson: string }>;
    const messagesByConversation = new Map<string, unknown[]>();
    for (const row of messages) {
      const list = messagesByConversation.get(row.conversationId) ?? [];
      list.push(parseJson(row.payloadJson, {}));
      messagesByConversation.set(row.conversationId, list);
    }
    const profileRow = this.database.prepare("SELECT name, avatar FROM app_user_profile WHERE id = 1").get() as { name?: string; avatar?: string } | undefined;
    const languageRow = this.database.prepare("SELECT value FROM app_preferences WHERE key = 'language'").get() as { value?: string } | undefined;

    return {
      workspaces: workspaces.map((workspace) => {
        const memberAgentIds = parseJson(workspace.memberAgentIdsJson, null);
        const folders = parseJson(workspace.foldersJson, []);
        const associations = parseJson(workspace.folderAssociationsJson, null);
        return {
          id: workspace.id,
          name: workspace.name,
          description: workspace.description,
          folders,
          folderAssociations: Array.isArray(associations) ? associations : (Array.isArray(folders) ? folders.map((folder, index) => ({ id: `local-${index}`, kind: "local", path: folder })) : []),
          ...(Array.isArray(memberAgentIds) ? { memberAgentIds: memberAgentIds.filter((id): id is string => typeof id === "string") } : {}),
          createdAt: workspace.createdAt,
          updatedAt: workspace.updatedAt
        };
      }),
      conversations: conversations.map((conversation) => ({
        id: conversation.id,
        workspaceId: conversation.workspaceId,
        title: conversation.title,
        titleManuallySet: Boolean(conversation.titleManuallySet),
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        agentIds: parseJson(conversation.agentIdsJson, []),
        messages: messagesByConversation.get(String(conversation.id)) ?? []
      })),
      userProfile: profileRow ? { name: profileRow.name ?? DEFAULT_APP_DATA.userProfile.name, avatar: profileRow.avatar ?? "" } : { ...DEFAULT_APP_DATA.userProfile },
      language: isLanguage(languageRow?.value) ? languageRow.value : "zh-CN"
    };
  }

  saveAppData(data: PersistedAppData): void {
    const begin = this.database.prepare("BEGIN IMMEDIATE");
    begin.run();
    try {
      this.database.prepare("DELETE FROM app_messages").run();
      this.database.prepare("DELETE FROM app_conversations").run();
      this.database.prepare("DELETE FROM app_workspaces").run();

      const insertWorkspace = this.database.prepare("INSERT INTO app_workspaces (id, name, description, folders_json, folder_associations_json, member_agent_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const value of data.workspaces) {
        const workspace = value as Record<string, any>;
        if (typeof workspace.id !== "string") continue;
        const memberAgentIds = Array.isArray(workspace.memberAgentIds) ? workspace.memberAgentIds.filter((id: unknown): id is string => typeof id === "string") : null;
        const folders = Array.isArray(workspace.folders) ? workspace.folders : [];
        const associations = Array.isArray(workspace.folderAssociations) ? workspace.folderAssociations : folders.map((folder: unknown, index: number) => ({ id: `local-${index}`, kind: "local", path: folder }));
        const localFolders = associations.filter((folder: any) => folder?.kind === "local" && typeof folder.path === "string").map((folder: any) => folder.path);
        insertWorkspace.run(workspace.id, String(workspace.name ?? ""), String(workspace.description ?? ""), json(localFolders), json(associations), json(memberAgentIds), Number(workspace.createdAt) || 0, Number(workspace.updatedAt) || 0);
      }
      this.database.prepare("DELETE FROM workspace_todos WHERE workspace_id NOT IN (SELECT id FROM app_workspaces)").run();

      const insertConversation = this.database.prepare("INSERT INTO app_conversations (id, workspace_id, title, title_manually_set, created_at, updated_at, agent_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?)");
      const insertMessage = this.database.prepare("INSERT INTO app_messages (id, conversation_id, position, payload_json) VALUES (?, ?, ?, ?)");
      for (const value of data.conversations) {
        const conversation = value as Record<string, any>;
        if (typeof conversation.id !== "string") continue;
        insertConversation.run(conversation.id, String(conversation.workspaceId ?? "default-workspace"), String(conversation.title ?? "新的协作"), conversation.titleManuallySet ? 1 : 0, Number(conversation.createdAt) || 0, Number(conversation.updatedAt) || 0, json(Array.isArray(conversation.agentIds) ? conversation.agentIds : []));
        if (Array.isArray(conversation.messages)) conversation.messages.forEach((message: unknown, position: number) => {
          const id = message && typeof message === "object" && typeof (message as Record<string, unknown>).id === "string" ? (message as Record<string, string>).id : `${conversation.id}-${position}`;
          insertMessage.run(id, conversation.id, position, json(message));
        });
      }

      const profile = data.userProfile ?? DEFAULT_APP_DATA.userProfile;
      this.database.prepare("INSERT INTO app_user_profile (id, name, avatar) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar").run(String(profile.name ?? DEFAULT_APP_DATA.userProfile.name), String(profile.avatar ?? ""));
      const language = isLanguage(data.language) ? data.language : "zh-CN";
      this.database.prepare("INSERT INTO app_preferences (key, value) VALUES ('language', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(language);
      this.database.prepare("INSERT INTO app_preferences (key, value) VALUES ('app-data-initialized', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  loadAgentSettings(): { initialized: boolean; settings: unknown; workspacePath: string } {
    const row = this.database.prepare("SELECT agents_json AS agentsJson, workspace_path AS workspacePath FROM acp_agent_settings WHERE id = 1").get() as { agentsJson?: string; workspacePath?: string } | undefined;
    return { initialized: Boolean(row), settings: parseJson(row?.agentsJson, null), workspacePath: row?.workspacePath ?? "" };
  }

  saveAgentSettings(settings: unknown, workspacePath: string): void {
    this.database.prepare("INSERT INTO acp_agent_settings (id, agents_json, workspace_path) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET agents_json = excluded.agents_json, workspace_path = excluded.workspace_path").run(json(settings), workspacePath);
  }

  close(): void {
    this.database.close();
  }
}
