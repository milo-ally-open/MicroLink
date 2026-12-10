import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { SqliteDatabase } from "./SqliteDatabase.ts";

test("database upgrade preserves legacy local folders and applies the remote workspace schema atomically", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "vibestudio-schema-migration-"));
  const databasePath = path.join(directory, "vibestudio.sqlite3");
  const legacy = new DatabaseSync(databasePath);
  legacy.exec(`
    CREATE TABLE app_workspaces (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      folders_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE app_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO app_workspaces VALUES ('w1', 'Legacy', '', '["/old/project"]', 1, 2);
    INSERT INTO app_preferences VALUES ('app-data-initialized', '1');
  `);
  legacy.close();

  const database = new SqliteDatabase(directory);
  try {
    const data = database.loadAppData();
    assert.deepEqual(data?.workspaces[0].folders, ["/old/project"]);
    assert.deepEqual(data?.workspaces[0].folderAssociations, [{ id: "local-0", kind: "local", path: "/old/project" }]);
    assert.equal((database.connection.prepare("PRAGMA user_version").get()).user_version, 2);
    assert.ok(database.connection.prepare("PRAGMA table_info(workspace_todos)").all().some((column) => column.name === "claimed_by_agent_id"));
    assert.ok(database.connection.prepare("PRAGMA table_info(remote_connections)").all().length > 0);
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
