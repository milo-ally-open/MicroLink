import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveApplicationWorkingDirectory } from "./applicationWorkingDirectory.ts";

test("keeps an existing application directory as the child process cwd", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vibestudio-app-root-"));
  try {
    assert.equal(resolveApplicationWorkingDirectory(root), root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("uses the physical parent directory for an app.asar application path", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vibestudio-asar-root-"));
  const resources = path.join(root, "resources");
  const archive = path.join(resources, "app.asar");
  try {
    mkdirSync(resources);
    writeFileSync(archive, "asar fixture");
    assert.equal(resolveApplicationWorkingDirectory(archive), resources);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("does not treat an Electron app.asar virtual mount as a physical application directory", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vibestudio-asar-mount-"));
  const resources = path.join(root, "resources");
  const archiveMount = path.join(resources, "app.asar");
  try {
    mkdirSync(archiveMount, { recursive: true });
    assert.equal(resolveApplicationWorkingDirectory(archiveMount), resources);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
