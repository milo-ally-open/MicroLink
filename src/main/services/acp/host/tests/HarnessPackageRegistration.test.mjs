import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { codexHarnessManifest } from "../../codex/manifest.ts";
import { dshHarnessManifest } from "../../dsh/manifest.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("Codex and DSH packages declare manifests consumed by their adapter registrations", async () => {
  const [codexPackage, dshPackage] = await Promise.all([
    readFile(path.join(root, "codex/package.json"), "utf8").then(JSON.parse),
    readFile(path.join(root, "dsh/package.json"), "utf8").then(JSON.parse)
  ]);
  assert.equal(codexPackage.vibestudio.manifest, "./manifest.ts");
  assert.equal(dshPackage.vibestudio.manifest, "./manifest.ts");
  assert.equal(codexPackage.name, "@vibestudio/acp-harness-codex");
  assert.equal(dshPackage.name, "@vibestudio/acp-harness-dsh");
  const [codexAdapter, dshAdapter, codexEntry, dshEntry] = await Promise.all([
    readFile(path.join(root, "codex/installation/CodexHarnessAdapter.ts"), "utf8"),
    readFile(path.join(root, "dsh/installation/DshHarnessAdapter.ts"), "utf8"),
    readFile(path.join(root, "codex/index.ts"), "utf8"),
    readFile(path.join(root, "dsh/index.ts"), "utf8")
  ]);
  assert.match(codexAdapter, /readonly manifest = codexHarnessManifest/);
  assert.match(dshAdapter, /readonly manifest = dshHarnessManifest/);
  assert.match(codexEntry, /registerCodexHarness/);
  assert.match(dshEntry, /registerDshHarness/);
  assert.deepEqual([codexHarnessManifest.id, dshHarnessManifest.id], ["codex", "deepseek"]);
});
