import assert from "node:assert/strict";
import test from "node:test";
import { defaultHarnessConfigurations } from "./HarnessConfiguration.ts";
import { applyKnownLegacyLaunchMigrations } from "./harnessLaunchMigration.ts";

test("migrates the known legacy Codex npm bridge and keeps a restorable copy", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const previous = {
    ...codex,
    command: "E:\\NodeJS\\node-v24.22.3-win-x64\\node.exe",
    args: ["E:\\NodeJS\\npm-global\\node_modules\\@agentclientprotocol\\codex-acp\\dist\\index.js"],
    cwd: "E:\\workspace",
    env: { CODEX_HOME: "D:\\Codex profile" },
    launchMode: "manual",
    verification: { ok: true, checkedAt: 123 }
  };

  const result = applyKnownLegacyLaunchMigrations([previous, deepseek]);
  const migrated = result.harnesses.find((harness) => harness.id === "codex");

  assert.equal(migrated.launchMode, "auto");
  assert.equal(migrated.command, "codex-acp");
  assert.deepEqual(migrated.args, []);
  assert.equal(migrated.cwd, previous.cwd);
  assert.deepEqual(migrated.env, previous.env);
  assert.equal("verification" in migrated, false);
  assert.equal(result.migrations.length, 1);
  assert.equal(result.migrations[0].reason, "legacy-codex-npm-bridge");
  assert.deepEqual(result.migrations[0].previousConfiguration, previous);
});

test("does not rewrite a custom Node-based Harness command", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const custom = {
    ...codex,
    command: "node.exe",
    args: ["C:\\tools\\custom-acp.js", "--profile", "local"],
    launchMode: "manual"
  };

  const result = applyKnownLegacyLaunchMigrations([custom, deepseek]);
  const restored = result.harnesses.find((harness) => harness.id === "codex");

  assert.equal(restored.launchMode, "manual");
  assert.equal(restored.command, custom.command);
  assert.deepEqual(restored.args, custom.args);
  assert.deepEqual(result.migrations, []);
});

test("migrates the former npm-based DSH default to automatic Desktop discovery", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const previous = {
    ...deepseek,
    command: "E:\\NodeJS\\node-v24.22.3-win-x64\\node.exe",
    args: ["E:\\NodeJS\\npm-global\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js", "--profile", "acp"],
    cwd: "E:\\workspace\\VibeStudio",
    env: { DSH_HOME: "D:\\dsh-home" },
    launchMode: "manual",
    verification: { ok: true, checkedAt: 456 }
  };

  const result = applyKnownLegacyLaunchMigrations([codex, previous]);
  const migrated = result.harnesses.find((harness) => harness.id === "deepseek");

  assert.equal(migrated.launchMode, "auto");
  assert.equal(migrated.command, "dsh");
  assert.deepEqual(migrated.args, ["--profile", "acp"]);
  assert.equal(migrated.cwd, previous.cwd);
  assert.deepEqual(migrated.env, previous.env);
  assert.equal("verification" in migrated, false);
  assert.equal(result.migrations.length, 1);
  assert.equal(result.migrations[0].reason, "legacy-deepseek-npm-cli");
  assert.deepEqual(result.migrations[0].previousConfiguration, previous);
});

test("migrates the former DSH default when VibeStudio appended its generated ACP patch", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const previous = {
    ...deepseek,
    command: "E:\\NodeJS\\node-v24.22.3-win-x64\\node.exe",
    args: [
      "E:\\NodeJS\\npm-global\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js",
      "--profile", "acp", "--patch",
      "C:\\Users\\Administrator\\AppData\\Roaming\\VibeStudio\\dsh-acp-deepseek.user.patch.yml"
    ],
    launchMode: "manual"
  };

  const result = applyKnownLegacyLaunchMigrations([codex, previous]);
  const migrated = result.harnesses.find((harness) => harness.id === "deepseek");

  assert.equal(migrated.launchMode, "auto");
  assert.equal(migrated.command, "dsh");
  assert.deepEqual(migrated.args, ["--profile", "acp"]);
  assert.equal(result.migrations[0].reason, "legacy-deepseek-npm-cli");
  assert.deepEqual(result.migrations[0].previousConfiguration, previous);
});

test("does not migrate a DSH npm command with custom arguments or a custom entry point", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const custom = {
    ...deepseek,
    command: "node.exe",
    args: ["C:\\tools\\custom-dsh.js", "--profile", "acp"],
    launchMode: "manual"
  };

  const result = applyKnownLegacyLaunchMigrations([codex, custom]);
  const restored = result.harnesses.find((harness) => harness.id === "deepseek");

  assert.equal(restored.launchMode, "manual");
  assert.equal(restored.command, custom.command);
  assert.deepEqual(restored.args, custom.args);
  assert.deepEqual(result.migrations, []);
});

test("does not migrate a DSH npm command with a user supplied patch", () => {
  const [codex, deepseek] = defaultHarnessConfigurations();
  const custom = {
    ...deepseek,
    command: "node.exe",
    args: [
      "C:\\tools\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js",
      "--profile", "acp", "--patch", "C:\\tools\\my-profile.yml"
    ],
    launchMode: "manual"
  };

  const result = applyKnownLegacyLaunchMigrations([codex, custom]);
  const restored = result.harnesses.find((harness) => harness.id === "deepseek");

  assert.equal(restored.launchMode, "manual");
  assert.deepEqual(restored.args, custom.args);
  assert.deepEqual(result.migrations, []);
});
