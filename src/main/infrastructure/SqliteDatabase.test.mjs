import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { SqliteDatabase } from "./SqliteDatabase.ts";
import { prepareUserDataDirectory } from "./userDataMigration.ts";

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

test("application conversations and messages survive closing and reopening the database", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "vibestudio-app-data-reopen-"));
  const conversation = {
    id: "room-persistent",
    workspaceId: "workspace-persistent",
    title: "持久化验证",
    titleManuallySet: false,
    createdAt: 100,
    updatedAt: 200,
    agentIds: ["codex"],
    messages: [
      { id: "message-user", kind: "user", text: "这条消息需要重启后还在", createdAt: 150 },
      { id: "message-assistant", kind: "assistant", agentId: "codex", text: "重启后仍可读取", createdAt: 200 }
    ]
  };
  const expected = {
    workspaces: [{ id: "workspace-persistent", name: "测试", description: "", folders: [], folderAssociations: [], createdAt: 1, updatedAt: 2 }],
    conversations: [conversation],
    userProfile: { name: "Milo", avatar: "" },
    language: "zh-CN"
  };
  const firstRun = new SqliteDatabase(directory);
  firstRun.saveAppData(expected);
  firstRun.close();
  const secondRun = new SqliteDatabase(directory);
  try {
    assert.deepEqual(secondRun.loadAppData()?.conversations, [conversation]);
    assert.equal(secondRun.connection.prepare("PRAGMA quick_check").get().quick_check, "ok");
  } finally {
    secondRun.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("user data migration verifies the copy, keeps the source, and does not overwrite later data", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "vibestudio-user-data-migration-"));
  const source = path.join(directory, "old-install", "data");
  const target = path.join(directory, "roaming", "VibeStudio");
  await mkdir(source, { recursive: true });
  await mkdir(target, { recursive: true });
  await writeFile(path.join(source, "vibestudio.sqlite3"), "legacy database");
  await writeFile(path.join(source, "settings.json"), "legacy settings");
  await writeFile(path.join(target, "browser-profile.json"), "existing profile data");
  try {
    assert.equal(await prepareUserDataDirectory(target, [source]), source);
    assert.equal(await readFile(path.join(source, "vibestudio.sqlite3"), "utf8"), "legacy database");
    assert.equal(await readFile(path.join(target, "vibestudio.sqlite3"), "utf8"), "legacy database");
    assert.equal(await readFile(path.join(target, "browser-profile.json"), "utf8"), "existing profile data");
    await writeFile(path.join(source, "settings.json"), "changed old data");
    assert.equal(await prepareUserDataDirectory(target, [source]), null);
    assert.equal(await readFile(path.join(target, "settings.json"), "utf8"), "legacy settings");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
