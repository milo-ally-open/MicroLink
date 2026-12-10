import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateFreshArtifacts } from "./validation.mjs";

test("fresh-artifact gate requires a new, non-empty output", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-packaging-test-"));
  try {
    await mkdir(path.join(root, "release"));
    const artifact = path.join(root, "release", "Vibe-Studio-test.exe");
    await writeFile(artifact, Buffer.alloc(2048, 1));
    const fresh = await validateFreshArtifacts(path.dirname(artifact), [path.basename(artifact)], Date.now() - 1000, 1024);
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0].size, 2048);

    await assert.rejects(validateFreshArtifacts(path.dirname(artifact), [], Date.now(), 1024), /No installer artifacts/);
    await assert.rejects(validateFreshArtifacts(path.dirname(artifact), [path.basename(artifact)], Date.now(), 4096), /unexpectedly small/);
    const old = new Date(Date.now() - 60_000);
    await utimes(artifact, old, old);
    await assert.rejects(validateFreshArtifacts(path.dirname(artifact), [path.basename(artifact)], Date.now(), 1024), /stale installer/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
