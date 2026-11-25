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
  "src/main/services/acp/common/AcpConnection.ts",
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

// Drives client-side file writes so the session-grant state machine is exercised.
writeFileSync(path.join(fixturesDir, "write-acp.cjs"), `
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const logFile = process.env.WRITE_LOG;
const dir = process.env.WRITE_DIR;
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const log = (entry) => fs.appendFileSync(logFile, JSON.stringify(entry) + "\\n");
let nextId = 100;
const files = ["one.txt", "two.txt", "three.txt"];
let index = 0;
function writeNext() {
  if (index >= files.length) return log({ done: true });
  const file = files[index++];
  const id = nextId++;
  log({ request: id, file });
  send({ jsonrpc: "2.0", id, method: "fs/write_text_file", params: { sessionId: "write-session", path: path.join(dir, file), content: file } });
}
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id !== undefined && !message.method) {
    log({ response: message.id, error: message.error || null });
    if (message.id >= 100) writeNext();
    return;
  }
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    return send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1, authMethods: [], agentCapabilities: {} } });
  }
  if (message.method === "session/new") {
    send({ jsonrpc: "2.0", id: message.id, result: { sessionId: "write-session" } });
    setTimeout(writeNext, 100);
    return;
  }
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
`);

// A server that advertises a device-code auth method and asks the client to
// open a URL, mirroring the Codex sign-in handshake.
writeFileSync(path.join(fixturesDir, "auth-acp.cjs"), `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let authenticateRequest = null;
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id !== undefined && !message.method) {
    if (message.id === 700) {
      if (authenticateRequest !== null) send({ jsonrpc: "2.0", id: authenticateRequest, result: {} });
    }
    return;
  }
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    return send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1, authMethods: [{ id: "chat-gpt-device-code", name: "Sign in" }], agentCapabilities: {} } });
  }
  if (message.method === "authenticate") {
    authenticateRequest = message.id;
    return send({ jsonrpc: "2.0", id: 700, method: "elicitation/create", params: { mode: "url", url: "https://example.com/device", message: "Open this page to sign in" } });
  }
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
`);

// Records every request so the checks can assert what MicroLink actually declared.
writeFileSync(path.join(fixturesDir, "scope-acp.cjs"), `const fs = require("node:fs");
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

const { AcpConnection } = require(path.join(libDir, "main", "services", "acp", "common", "AcpConnection.js"));
const { PermissionService } = require(path.join(libDir, "main", "services", "PermissionService.js"));
const { WorkspaceService } = require(path.join(libDir, "main", "services", "WorkspaceService.js"));
const { AgentCommunicationServer } = require(path.join(libDir, "main", "services", "acp", "common", "AgentCommunicationServer.js"));

const workspace = new WorkspaceService(root);

function createConnection(script, events, options = {}) {
  const permissions = new PermissionService((event) => events.push(event));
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
      permission: options.permission ?? { mode: "workspace-write", readOnlyFolders: [] },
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
  return { connection, communication, permissions };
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

check("a session grant covers later client writes in the same folder", async () => {
  const logFile = path.join(workDir, "write-log.jsonl");
  const targetDir = path.join(workDir, "write-target");
  rmSync(logFile, { force: true });
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  process.env.WRITE_LOG = logFile;
  process.env.WRITE_DIR = targetDir;
  const events = [];
  const { connection, communication, permissions } = createConnection("write-acp.cjs", events, {
    workspace: new WorkspaceService(targetDir)
  });
  try {
    await connection.start();
    const answered = new Set();
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      for (const request of events.filter((event) => event.type === "permission_request" && !answered.has(event.approvalId))) {
        answered.add(request.approvalId);
        permissions.answer(request.approvalId, "allow-session");
      }
      const log = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
      if (log.includes('"done":true')) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const requests = events.filter((event) => event.type === "permission_request");
    assert.equal(requests.length, 1, "the session grant should suppress later prompts");
    assert.equal(requests[0].source, "client-fs");
    const result = events.find((event) => event.type === "permission_result");
    assert.equal(result?.decision, "session");
    assert.equal(result?.source, "client-fs");
    for (const file of ["one.txt", "two.txt", "three.txt"]) {
      assert.equal(readFileSync(path.join(targetDir, file), "utf8"), file, `${file} should be written`);
    }
  } finally {
    delete process.env.WRITE_LOG;
    delete process.env.WRITE_DIR;
    connection.dispose();
    communication.dispose();
  }
});

check("a read-only permission mode still declares extra folders for reading", async () => {
  const logFile = path.join(workDir, "scope-primary.jsonl");
  rmSync(logFile, { force: true });
  process.env.SCOPE_LOG = logFile;
  process.env.SCOPE_MODE = "additional";
  const secondary = path.join(root, "out");
  const events = [];
  const { connection, communication } = createConnection("scope-acp.cjs", events, {
    workspace: new WorkspaceService([root, secondary]),
    instructions: "Scope:\n{{workspace_folders}}",
    permission: { mode: "read-only", readOnlyFolders: [] }
  });
  try {
    await connection.start();
    assert.equal(connection.getCapabilities().additionalDirectories, true);
    await connection.prompt("hello");
    const log = readFileSync(logFile, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const created = log.find((entry) => entry.method === "session/new");
    assert.deepEqual(created.params.additionalDirectories, [secondary], "read-only mode still grants read scope");
    const prompted = log.find((entry) => entry.method === "session/prompt");
    assert.match(prompted.params.prompt[0].text, /已通过 ACP 声明/, "the declared folders remain declared");
  } finally {
    delete process.env.SCOPE_MODE;
    connection.dispose();
    communication.dispose();
  }
});

check("read-only mode still declares extra folders but refuses client writes", async () => {
  const logFile = path.join(workDir, "write-readonly.jsonl");
  const targetDir = path.join(workDir, "readonly-target");
  rmSync(logFile, { force: true });
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  process.env.WRITE_LOG = logFile;
  process.env.WRITE_DIR = targetDir;
  const events = [];
  const { connection, communication } = createConnection("write-acp.cjs", events, {
    workspace: new WorkspaceService(targetDir),
    permission: { mode: "read-only", readOnlyFolders: [] }
  });
  try {
    await connection.start();
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const log = existsSync(logFile) ? readFileSync(logFile, "utf8") : "";
      if (log.includes('"done":true')) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(events.filter((event) => event.type === "permission_request").length, 0, "read-only mode must not ask the user");
    const denials = events.filter((event) => event.type === "permission_result" && event.decision === "deny");
    assert.ok(denials.length >= 1, "the policy denial should be recorded");
    for (const file of ["one.txt", "two.txt", "three.txt"]) {
      assert.equal(existsSync(path.join(targetDir, file)), false, `${file} must not be written`);
    }
  } finally {
    delete process.env.WRITE_LOG;
    delete process.env.WRITE_DIR;
    connection.dispose();
    communication.dispose();
  }
});

check("a Codex-style sign-in relays the browser URL and finishes without a session", async () => {
  const events = [];
  const { connection, communication } = createConnection("auth-acp.cjs", events);
  try {
    await connection.authenticate("chat-gpt-device-code");
    const authUrl = events.find((event) => event.type === "auth_url");
    assert.equal(authUrl?.url, "https://example.com/device");
    assert.match(authUrl.message, /sign in/);
    assert.equal(events.filter((event) => event.type === "agent_status" && event.status === "online").length, 0, "sign-in must not create a chat session");
  } finally {
    connection.dispose();
    communication.dispose();
  }
});

check("an auth method the server never advertised is rejected", async () => {
  const events = [];
  const { connection, communication } = createConnection("fake-acp.cjs", events);
  try {
    await assert.rejects(() => connection.authenticate("chat-gpt-device-code"), /没有提供所需的登录方式/);
  } finally {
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
