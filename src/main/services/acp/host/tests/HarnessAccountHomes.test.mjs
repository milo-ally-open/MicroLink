import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveCodexHome } from "../../codex/authentication/codexAccountHome.ts";
import { resolveDshAccountHome } from "../../dsh/authentication/dshAccountHome.ts";

test("Harness account homes reuse explicit, inherited, and existing signed-in profiles without copying credentials", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-harness-home-"));
  const originalEnvironment = Object.fromEntries(["HOME", "USERPROFILE", "CODEX_HOME", "DSH_HOME"].map((key) => [key, process.env[key]]));
  const profile = path.join(root, "profile");
  const userData = path.join(root, "vibestudio-data");
  const legacy = path.join(userData, "codex-home");
  const explicit = path.join(root, "explicit-codex");
  const inherited = path.join(root, "inherited-dsh");

  try {
    await mkdir(profile, { recursive: true });
    await mkdir(legacy, { recursive: true });
    await mkdir(path.join(profile, ".dsh"), { recursive: true });
    await mkdir(inherited, { recursive: true });
    await writeFile(path.join(profile, ".dsh", ".credentials.yaml"), "test-only marker");
    await writeFile(path.join(legacy, "auth.json"), "test-only marker");

    process.env.HOME = profile;
    process.env.USERPROFILE = profile;
    delete process.env.CODEX_HOME;
    delete process.env.DSH_HOME;

    // A signed-in standard profile wins over a legacy profile, without reading its contents.
    await mkdir(path.join(profile, ".codex"), { recursive: true });
    await writeFile(path.join(profile, ".codex", "auth.json"), "test-only marker");
    assert.deepEqual(resolveCodexHome(undefined, userData), {
      path: path.join(profile, ".codex"), source: "user-profile"
    });
    assert.deepEqual(resolveDshAccountHome(undefined, userData), {
      path: path.join(profile, ".dsh"), source: "user-profile"
    });

    process.env.CODEX_HOME = " ";
    process.env.DSH_HOME = inherited;
    const configured = { env: { CODEX_HOME: explicit } };
    assert.deepEqual(resolveCodexHome(configured, userData), {
      path: explicit, source: "harness-setting"
    });
    assert.deepEqual(resolveDshAccountHome(undefined, userData), {
      path: inherited, source: "environment"
    });

    // With no standard profile, the recognized VibeStudio legacy profile remains usable.
    const emptyProfile = path.join(root, "empty-profile");
    await mkdir(emptyProfile, { recursive: true });
    process.env.HOME = emptyProfile;
    process.env.USERPROFILE = emptyProfile;
    delete process.env.DSH_HOME;
    assert.deepEqual(resolveCodexHome(undefined, userData), {
      path: legacy, source: "vibestudio-legacy"
    });
  } finally {
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
