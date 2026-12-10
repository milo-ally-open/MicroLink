import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildLaunchCommand, buildLaunchEnvironment, windowsCommandHost } from "./launchCommand.ts";

function makeHarness(command, args = [], env = {}) {
  return {
    id: "deepseek",
    name: "DeepSeek Harness",
    description: "",
    command,
    args,
    cwd: "",
    env,
    capabilityProfile: "deepseek",
    builtIn: true
  };
}

test("external launch resolves an explicit executable path containing spaces", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-harness-path-"));
  try {
    const extension = process.platform === "win32" ? ".exe" : "";
    const executable = path.join(directory, `mock harness${extension}`);
    await writeFile(executable, "mock executable", "utf8");
    if (process.platform !== "win32") await chmod(executable, 0o755);

    const resolution = buildLaunchCommand(makeHarness(executable, ["--profile", "acp"]), {
      searchDirectories: [],
      baseDirectory: directory,
      nodeRuntimePath: null
    });

    assert.equal(resolution.error, "");
    assert.equal(resolution.executablePath, path.resolve(executable));
    assert.equal(resolution.launch?.args.join(" "), "--profile acp");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Windows npm command shims are launched through cmd.exe with their arguments", async (context) => {
  if (process.platform !== "win32") {
    context.skip("Windows command shim behavior is checked on Windows runners.");
    return;
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-harness-shim-"));
  try {
    const shim = path.join(directory, "dsh.cmd");
    await writeFile(shim, "@echo off\r\n", "utf8");

    const resolution = buildLaunchCommand(makeHarness("dsh", ["--profile", "acp"]), {
      searchDirectories: [directory],
      baseDirectory: directory,
      nodeRuntimePath: null
    });

    assert.equal(resolution.error, "");
    assert.equal(resolution.executablePath, shim);
    assert.equal(resolution.launch?.command, windowsCommandHost());
    assert.equal(resolution.launch?.windowsVerbatimArguments, true);
    assert.deepEqual(resolution.launch?.args.slice(0, 3), ["/d", "/s", "/c"]);
    assert.match(resolution.launch?.args[3] ?? "", /dsh\.cmd/);
    assert.match(resolution.launch?.args[3] ?? "", /--profile acp/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Harness environment merges PATH entries and retains one platform PATH key", () => {
  const environment = buildLaunchEnvironment(
    { Path: "base-path", VIBESTUDIO_BASE: "kept" },
    makeHarness("dsh", [], { PATH: "configured-path", VIBESTUDIO_AGENT: "test" }),
    ["extra-path"]
  );
  const pathEntries = Object.keys(environment).filter((key) => key.toUpperCase() === "PATH");

  assert.equal(pathEntries.length, 1);
  assert.ok(environment.PATH?.includes("configured-path"));
  assert.ok(environment.PATH?.includes("extra-path"));
  assert.equal(environment.VIBESTUDIO_BASE, "kept");
  assert.equal(environment.VIBESTUDIO_AGENT, "test");
});

test("an explicit Node executable is not replaced by the embedded Electron runtime", async (context) => {
  if (process.platform !== "win32") {
    context.skip("Windows executable path behavior is checked on Windows runners.");
    return;
  }

  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-node-path-"));
  try {
    const configuredNode = path.join(directory, "configured node.exe");
    const embeddedElectron = path.join(directory, "VibeStudio.exe");
    await writeFile(configuredNode, "mock node", "utf8");
    await writeFile(embeddedElectron, "mock electron", "utf8");

    const resolution = buildLaunchCommand(makeHarness(configuredNode, ["server.js"]), {
      searchDirectories: [],
      baseDirectory: directory,
      nodeRuntimePath: embeddedElectron
    });

    assert.equal(resolution.launch?.command, configuredNode);
    assert.equal(resolution.executablePath, configuredNode);
    assert.deepEqual(resolution.launch?.args, ["server.js"]);
    assert.equal(resolution.launch?.env, undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
