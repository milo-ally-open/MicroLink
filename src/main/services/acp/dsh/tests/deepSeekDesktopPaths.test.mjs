import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { deepSeekDesktopWindowsCliCandidates } from "../installation/deepSeekDesktopPaths.ts";

test("DeepSeek Desktop CLI discovery includes the documented per-user and machine install layouts", () => {
  const candidates = deepSeekDesktopWindowsCliCandidates("C:\\Users\\A\\AppData\\Local", "C:\\Program Files");
  assert.equal(candidates[0], path.win32.join("C:\\Users\\A\\AppData\\Local", "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.cmd"));
  assert.equal(candidates[1], path.win32.join("C:\\Users\\A\\AppData\\Local", "Programs", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.exe"));
  assert.ok(candidates.includes(path.win32.join("C:\\Program Files", "DeepSeek Harness", "resources", "runtime", "cli", "bin", "dsh.cmd")));
});

test("DeepSeek Desktop CLI discovery prioritizes the registered install location", () => {
  const installed = "E:\\DeepSeekHarness";
  const candidates = deepSeekDesktopWindowsCliCandidates("C:\\Users\\A\\AppData\\Local", "C:\\Program Files", [installed]);

  assert.equal(candidates[0], path.win32.join(installed, "resources", "runtime", "cli", "bin", "dsh.cmd"));
  assert.equal(candidates[1], path.win32.join(installed, "resources", "runtime", "cli", "bin", "dsh.exe"));
});
