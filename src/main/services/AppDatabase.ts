import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppLanguage, PersistedAppData } from "../../shared/types";

const DEFAULT_APP_DATA: PersistedAppData = {
  workspaces: [],
  conversations: [],
  userProfile: { name: "本机用户", avatar: "" },
  language: "zh-CN"
};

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
export class AppDatabase {
  private readonly database: DatabaseSync;

  constructor(userDataPath: string) {
    mkdirSync(userDataPath, { recursive: true });
    const databasePath = path.join(userDataPath, "microlink.sqlite3");
    const legacyDatabasePath = path.join(userDataPath, "tongpin.sqlite3");
    if (!existsSync(databasePath) && existsSync(legacyDatabasePath)) {
      const legacyDatabase = new DatabaseSync(legacyDatabasePath);
      try {
        const checkpoint = legacyDatabase.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get() as { busy?: number } | undefined;
        if (checkpoint?.busy) throw new Error("The previous application database is still in use; close other MicroLink windows and retry.");
      }
      finally { legacyDatabase.close(); }
      copyFileSync(legacyDatabasePath, databasePath);
    }
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS app_workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        folders_json TEXT NOT NULL,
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
    `);
  }

  loadAppData(): PersistedAppData | null {
    const marker = this.database.prepare("SELECT value FROM app_preferences WHERE key = 'app-data-initialized'").get() as { value?: string } | undefined;
    if (marker?.value !== "1") return null;

    const workspaces = this.database.prepare("SELECT id, name, description, folders_json AS foldersJson, created_at AS createdAt, updated_at AS updatedAt FROM app_workspaces ORDER BY rowid").all() as Array<Record<string, unknown>>;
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
      workspaces: workspaces.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        description: workspace.description,
        folders: parseJson(workspace.foldersJson, []),
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt
      })),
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

      const insertWorkspace = this.database.prepare("INSERT INTO app_workspaces (id, name, description, folders_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
      for (const value of data.workspaces) {
        const workspace = value as Record<string, any>;
        if (typeof workspace.id !== "string") continue;
        insertWorkspace.run(workspace.id, String(workspace.name ?? ""), String(workspace.description ?? ""), json(workspace.folders ?? []), Number(workspace.createdAt) || 0, Number(workspace.updatedAt) || 0);
      }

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

  loadAgentSettings(): { initialized: boolean; agents: unknown[]; workspacePath: string } {
    const row = this.database.prepare("SELECT agents_json AS agentsJson, workspace_path AS workspacePath FROM acp_agent_settings WHERE id = 1").get() as { agentsJson?: string; workspacePath?: string } | undefined;
    const agents = parseJson(row?.agentsJson, []);
    return { initialized: Boolean(row), agents: Array.isArray(agents) ? agents : [], workspacePath: row?.workspacePath ?? "" };
  }

  saveAgentSettings(agents: unknown[], workspacePath: string): void {
    this.database.prepare("INSERT INTO acp_agent_settings (id, agents_json, workspace_path) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET agents_json = excluded.agents_json, workspace_path = excluded.workspace_path").run(json(agents), workspacePath);
  }

  close(): void {
    this.database.close();
  }
}
