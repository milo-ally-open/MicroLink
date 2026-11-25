/**
 * Checks AcpConnection's transient-startup behaviour without Electron:
 * a Harness launch that fails once because a state file is briefly locked must
 * be retried silently, while a real failure is reported exactly once.
 *
 * Run with `npm run check:acp`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workDir = path.join(root, "out", "acp-retry-check");
const libDir = path.join(workDir, "lib");
const fixturesDir = path.join(workDir, "fixtures");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");

execFileSync(process.execPath, [
  tsc,
  "src/main/services/acp/AcpConnection.ts",
  "--outDir", libDir,
  "--module", "commonjs",
  "--target", "es2022",
  "--moduleResolution", "node",
  "--esModuleInterop",
  "--skipLibCheck",
  "--types", "node",
  "--rootDir", "src"
], { cwd: root, stdio: "inherit" });

mkdirSync(libDir, { recursive: true });
mkdirSync(fixturesDir, { recursive: true });
// The generated modules are CommonJS, but the repository package.json is ESM.
writeFileSync(path.join(libDir, "package.json"), '{"type":"commonjs"}');

writeFileSync(path.join(fixturesDir, "fake-acp.cjs"), `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  if (message.method === "initialize") return send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1, authMethods: [] } });
  if (message.method === "session/new") return send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "fake-session" } });
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
`);

writeFileSync(path.join(fixturesDir, "flaky-acp.cjs"), `
const fs = require("node:fs");
const path = require("node:path");
const marker = process.env.RETRY_MARKER;
let attempts = 0;
try { attempts = Number(fs.readFileSync(marker, "utf8")) || 0; } catch { attempts = 0; }
fs.writeFileSync(marker, String(attempts + 1));
if (attempts === 0) {
  process.stderr.write("Error: EPERM: operation not permitted, open 'C:\\\\Users\\\\Administrator\\\\.dsh\\\\profiles\\\\acp\\\\cordis.yml'\\n");
  process.exit(1);
}
require(path.join(__dirname, "fake-acp.cjs"));
`);

writeFileSync(path.join(fixturesDir, "broken-acp.cjs"), `
process.stderr.write("Error: Cannot find module './missing-adapter.js'\\n");
process.exit(1);
`);

// Records every request so the checks can assert what MicroLink actually declared.
writeFileSync(path.join(fixturesDir, "scope-acp.cjs"), `
const fs = require("node:fs");
const readline = require("node:readline");
const logFile = process.env.SCOPE_LOG;
const advertiseAdditionalDirectories = process.env.SCOPE_MODE === "additional";
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  fs.appendFileSync(logFile, JSON.stringify({ method: message.method, params: message.params }) + "\\n");
  if (message.method === "initialize") {
    return send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: 1,
        authMethods: [],
        agentCapabilities: {
          sessionCapabilities: advertiseAdditionalDirectories ? { additionalDirectories: {} } : {}
        }
      }
    });
  }
  if (message.method === "session/new") return send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "scope-session" } });
  if (message.method === "session/prompt") return send({ jsonrpc: "2.0", id: message.id, result: { stopReason: "end_turn" } });
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
`);

const require = createRequire(import.meta.url);

// AcpConnection imports Electron and an ESM-only MCP package; both are replaced
// because neither is involved in the launch/retry state machine under test.
const Module = require("node:module");
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "electron") {
    return {
      shell: { openExternal: async () => undefined },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      app: { getAppPath: () => root, isPackaged: false },
      clipboard: { write: async () => undefined },
      ClipboardItem: class {}
    };
  }
  if (request === "@modelcontextprotocol/server") {
    return { McpServer: class {}, WebStandardStreamableHTTPServerTransport: class {} };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { AcpConnection } = require(path.join(libDir, "main", "services", "acp", "AcpConnection.js"));
const { PermissionService } = require(path.join(libDir, "main", "services", "PermissionService.js"));
const { WorkspaceService } = require(path.join(libDir, "main", "services", "WorkspaceService.js"));
const { AgentCommunicationServer } = require(path.join(libDir, "main", "services", "acp", "AgentCommunicationServer.js"));

const workspace = new WorkspaceService(root);

function createConnection(script, events, options = {}) {
  const permissions = new PermissionService(() => undefined);
  const communication = new AgentCommunicationServer({ listAgents: () => [], sendMessage: async () => ({ messageId: "x" }) });
  const connection = new AcpConnection(
    {
      id: "fake-agent",
      harnessId: "fake",
      harnessName: "Fake",
      harnessProfile: "generic",
      name: "Fake",
      role: "Fake",
      description: "",
      instructions: options.instructions ?? "Test agent.",
      avatar: "",
      isDefault: false,
      model: "",
      reasoningEffort: "",
      capabilities: { mode: "custom", tools: [], mcpServers: [], mcpTools: {}, skills: [], plugins: [] },
      configured: true,
      setupHint: ""
    },
    "retry-test",
    { command: process.execPath, args: [path.join(fixturesDir, script)] },
    options.workspace ?? workspace,
    permissions,
    communication,
    (event) => events.push(event),
    { ...process.env }
  );
  return { connection, communication };
}

const marker = path.join(workDir, "attempts.txt");
rmSync(marker, { force: true });
process.env.RETRY_MARKER = marker;

const checks = [];
const check = (name, run) => checks.push({ name, run });

check("a transient EPERM launch is retried silently and ends online", async () => {
  rmSync(marker, { force: true });
  const events = [];
  const { connection, communication } = createConnection("flaky-acp.cjs", events);
  try {
    await connection.start();
    assert.equal(connection.status, "online");
    assert.equal(readFileSync(marker, "utf8"), "2", "the Harness should be launched twice");
    const errors = events.filter((event) => event.type === "agent_error" || (event.type === "agent_status" && event.status === "error"));
    assert.deepEqual(errors, [], "a recovered transient failure must not surface as an error");
    assert.equal(events.filter((event) => event.type === "agent_status" && event.detail.includes("正在重试")).length, 1);
  } finally {
    connection.dispose();
    communication.dispose();
  }
});

check("a non-retryable launch failure is reported exactly once", async () => {
  rmSync(marker, { force: true });
  const events = [];
  const { connection, communication } = createConnection("broken-acp.cjs", events);
  try {
    await assert.rejects(() => connection.start());
    const errors = events.filter((event) => event.type === "agent_error");
    assert.equal(errors.length, 1, "the failure must be reported once");
    assert.match(errors[0].message, /missing-adapter/);
    assert.equal(existsSync(marker), false, "a non-retryable failure must not relaunch");
  } finally {
    connection.dispose();
    communication.dispose();
  }
});

check("without the capability only cwd is declared and extra folders stay undeclared", async () => {
  const logFile = path.join(workDir, "scope-plain.jsonl");
  rmSync(logFile, { force: true });
  process.env.SCOPE_LOG = logFile;
  delete process.env.SCOPE_MODE;
  const secondary = path.join(root, "out");
  const events = [];
  const { connection, communication } = createConnection("scope-acp.cjs", events, {
    workspace: new WorkspaceService([root, secondary]),
    instructions: "Scope:\n{{workspace_folders}}"
  });
  try {
    await connection.start();
    assert.deepEqual(connection.getCapabilities(), {
      additionalDirectories: false,
      systemPrompt: false,
      sessionList: false,
      sessionResume: false
    });
    await connection.prompt("hello");
    const log = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const created = log.find((entry) => entry.method === "session/new");
    assert.equal(created.params.cwd, root, "the first folder is the session cwd");
    assert.equal(created.params.additionalDirectories, undefined, "unsupported capabilities must not be sent");
    const prompted = log.find((entry) => entry.method === "session/prompt");
    const text = prompted.params.prompt[0].text;
    assert.match(text, /没有通过 ACP 声明/, "undeclared folders must be described as such");
    assert.match(text, /out/, "the undeclared folder should still be listed");
  } finally {
    connection.dispose();
    communication.dispose();
  }
});

check("an advertised capability declares the remaining folders instead", async () => {
  const logFile = path.join(workDir, "scope-additional.jsonl");
  rmSync(logFile, { force: true });
  process.env.SCOPE_LOG = logFile;
  process.env.SCOPE_MODE = "additional";
  const secondary = path.join(root, "out");
  const events = [];
  const { connection, communication } = createConnection("scope-acp.cjs", events, {
    workspace: new WorkspaceService([root, secondary]),
    instructions: "Scope:\n{{workspace_folders}}"
  });
  try {
    await connection.start();
    assert.equal(connection.getCapabilities().additionalDirectories, true);
    await connection.prompt("hello");
    const log = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const created = log.find((entry) => entry.method === "session/new");
    assert.deepEqual(created.params.additionalDirectories, [secondary], "advertised capability should declare extra folders");
    const prompted = log.find((entry) => entry.method === "session/prompt");
    const text = prompted.params.prompt[0].text;
    assert.match(text, /已通过 ACP 声明/, "declared folders must be labeled as declared");
    assert.doesNotMatch(text, /没有通过 ACP 声明/, "nothing should remain undeclared when the capability is advertised");
  } finally {
    delete process.env.SCOPE_MODE;
    connection.dispose();
    communication.dispose();
  }
});

let failures = 0;
for (const { name, run } of checks) {
  try {
    await run();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`\n${checks.length - failures}/${checks.length} ACP scope and launch checks passed`);
if (failures) process.exitCode = 1;
