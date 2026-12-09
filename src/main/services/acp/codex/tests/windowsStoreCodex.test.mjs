import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { windowsStoreCodexCliPath } from "../installation/windowsStoreCodex.ts";

test("Windows Store discovery ignores the newer Codex runtime package", () => {
  const cliPackage = "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1120.6357.0_x64__package";
  const runtimePackage = "C:\\Program Files\\WindowsApps\\OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__package";
  const expected = path.win32.join(cliPackage, "app", "resources", "codex.exe");
  const found = windowsStoreCodexCliPath([
    { Name: "OpenAI.CodexPrimaryRuntime.v26-1130-87-0", Version: "26.1130.87.0", InstallLocation: runtimePackage },
    { Name: "OpenAI.Codex", Version: "26.1120.6357.0", InstallLocation: cliPackage }
  ], (candidate) => candidate === expected);

  assert.equal(found, expected);
});

test("Windows Store discovery chooses the newest installed Codex CLI package with an executable", () => {
  const older = "C:\\Packages\\OpenAI.Codex_1";
  const newer = "C:\\Packages\\OpenAI.Codex_2";
  const expected = path.win32.join(newer, "app", "resources", "codex.exe");
  const found = windowsStoreCodexCliPath([
    { Name: "OpenAI.Codex", Version: "1.0.0.0", InstallLocation: older },
    { Name: "OpenAI.Codex", Version: "2.0.0.0", InstallLocation: newer }
  ], (candidate) => candidate === expected);

  assert.equal(found, expected);
});

test("Windows Store discovery returns null when no Codex app executable exists", () => {
  const found = windowsStoreCodexCliPath([
    { Name: "OpenAI.CodexPrimaryRuntime.v26-1130-87-0", Version: "26.1130.87.0", InstallLocation: "C:\\Packages\\Runtime" }
  ], () => true);

  assert.equal(found, null);
});
