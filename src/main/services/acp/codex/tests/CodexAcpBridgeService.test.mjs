import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CodexAcpBridgeService } from "../runtime/CodexAcpBridgeService.ts";

test("does not advertise an incomplete or altered Codex ACP runtime", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-codex-runtime-"));
  const nodeModules = path.join(root, "node_modules");
  const packageDirectory = path.join(nodeModules, "@agentclientprotocol", "codex-acp");
  await mkdir(path.join(packageDirectory, "dist"), { recursive: true });
  await writeFile(path.join(packageDirectory, "package.json"), JSON.stringify({
    name: "@agentclientprotocol/codex-acp",
    version: "2.13.0",
    type: "module"
  }));
  await writeFile(path.join(packageDirectory, "dist", "index.js"), "export {};\n");

  try {
    const service = new CodexAcpBridgeService(nodeModules);
    assert.equal(await service.getInstalledEntry(), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not advertise a runtime when the packaged node_modules root is absent", async () => {
  const service = new CodexAcpBridgeService(undefined);
  assert.equal(await service.getInstalledEntry(), null);
});
