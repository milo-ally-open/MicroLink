import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { probeHarnessConfiguration } from "./HarnessProbe.ts";

const acpServerSource = `
import { createInterface } from "node:readline";

const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: Number(process.env.MOCK_ACP_VERSION || 1),
        agentInfo: { name: "Mock ACP Agent", version: "1.2.3" },
        agentCapabilities: {
          sessionCapabilities: { additionalDirectories: true, list: true, resume: false }
        }
      }
    }) + "\\n");
  } else if (message.method === "session/new") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        sessionId: "mock-session",
        configOptions: [{
          id: "model",
          category: "model",
          type: "select",
          options: [{ name: "Mock model" }]
        }]
      }
    }) + "\\n");
  }
});
`;

async function createServerFixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-acp-probe-"));
  const serverPath = path.join(directory, "mock-acp-server.mjs");
  await writeFile(serverPath, acpServerSource, "utf8");
  return { directory, serverPath };
}

function makeHarness(command, args, env = {}) {
  return {
    id: "codex",
    name: "Codex",
    description: "",
    command,
    args,
    cwd: "",
    env,
    capabilityProfile: "codex",
    builtIn: true
  };
}

test("external ACP command completes v1 initialization and returns negotiated details", async () => {
  const fixture = await createServerFixture();
  try {
    const report = await probeHarnessConfiguration({
      harness: makeHarness(process.execPath, [fixture.serverPath]),
      workspace: fixture.directory,
      baseDirectory: fixture.directory,
      searchDirectories: [],
      nodeRuntimePath: process.execPath,
      environment: { ...process.env },
      timeoutMs: 3000
    });

    assert.equal(report.ok, true, report.error?.message);
    assert.equal(report.protocolVersion, 1);
    assert.equal(report.agentName, "Mock ACP Agent");
    assert.equal(report.agentVersion, "1.2.3");
    assert.deepEqual(report.models, ["Mock model"]);
    assert.deepEqual(report.capabilities, {
      additionalDirectories: true,
      systemPrompt: false,
      sessionList: true,
      sessionResume: false
    });
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("external ACP command reports an unsupported negotiated version", async () => {
  const fixture = await createServerFixture();
  try {
    const report = await probeHarnessConfiguration({
      harness: makeHarness(process.execPath, [fixture.serverPath], { MOCK_ACP_VERSION: "2" }),
      workspace: fixture.directory,
      baseDirectory: fixture.directory,
      searchDirectories: [],
      nodeRuntimePath: process.execPath,
      environment: { ...process.env, MOCK_ACP_VERSION: "2" },
      timeoutMs: 3000
    });

    assert.equal(report.ok, false);
    assert.equal(report.error?.code, "protocol-mismatch");
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("missing external ACP command produces an actionable missing-command report", async () => {
  const fixture = await createServerFixture();
  try {
    const report = await probeHarnessConfiguration({
      harness: makeHarness("vibestudio-command-that-does-not-exist", []),
      workspace: fixture.directory,
      baseDirectory: fixture.directory,
      searchDirectories: [],
      environment: { ...process.env },
      timeoutMs: 3000
    });

    assert.equal(report.ok, false);
    assert.equal(report.error?.code, "missing-command");
    assert.match(report.error?.nextStep ?? "", /安装|路径/);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});
