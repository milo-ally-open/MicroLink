/**
 * Checks the Harness connectivity test without Electron: a draft Harness is
 * really spawned, `initialize` + `session/new` are completed, and every failure
 * maps to the category the dialog shows.
 *
 * Run with `npm run check:probe`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "out", "probe-check");
const fixturesDir = path.join(outDir, "fixtures");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");

execFileSync(process.execPath, [
  tsc,
  "src/main/utils/launchCommand.ts",
  "src/main/services/acp/common/HarnessProbe.ts",
  "src/main/services/acp/common/HarnessRegistry.ts",
  "--outDir", outDir,
  "--module", "commonjs",
  "--target", "es2022",
  "--moduleResolution", "node",
  "--esModuleInterop",
  "--skipLibCheck",
  "--types", "node",
  "--rootDir", "src"
], { cwd: root, stdio: "inherit" });

mkdirSync(fixturesDir, { recursive: true });
// The generated modules are CommonJS, but the repository package.json is ESM.
writeFileSync(path.join(outDir, "package.json"), '{"type":"commonjs"}');

// A well-behaved server: advertises capabilities, asks the client for a
// permission decision before creating the session, and publishes a model list.
writeFileSync(path.join(fixturesDir, "fake-ok.cjs"), `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let newSessionRequest = null;
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id !== undefined && !message.method) {
    if (message.id === 900) {
      // Only a client that refuses the permission request gets a session back.
      const cancelled = message.result && message.result.outcome && message.result.outcome.outcome === "cancelled";
      return send({ jsonrpc: "2.0", id: newSessionRequest, result: cancelled ? { sessionId: "probe-session", configOptions: configOptions() } : {} });
    }
    return;
  }
  if (message.id === undefined) return;
  if (message.method === "initialize") {
    return send({
      jsonrpc: "2.0",
      id: message.id,
      result: {
        protocolVersion: 1,
        authMethods: [],
        agentInfo: { name: "fake-acp", title: "Fake ACP", version: "9.9.9" },
        agentCapabilities: {
          sessionCapabilities: { additionalDirectories: {}, list: {}, resume: {} }
        }
      }
    });
  }
  if (message.method === "session/new") {
    newSessionRequest = message.id;
    return send({
      jsonrpc: "2.0",
      id: 900,
      method: "session/request_permission",
      params: { sessionId: "probe-session", toolCall: { toolCallId: "t1" }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] }
    });
  }
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
function configOptions() {
  return [
    {
      id: "model",
      category: "model",
      type: "select",
      currentValue: "flash",
      options: [
        { value: "flash", name: "DeepSeek Flash" },
        { group: "deepseek", options: [{ value: "pro", name: "DeepSeek Pro" }] }
      ]
    },
    { id: "thought_level", category: "thought_level", type: "select", currentValue: "high", options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] }
  ];
}
`);

writeFileSync(path.join(fixturesDir, "fake-exit.cjs"), `
process.stderr.write("Error: Cannot find module './missing-adapter.js'\\n");
process.exit(3);
`);

writeFileSync(path.join(fixturesDir, "fake-protocol.cjs"), `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  if (message.method === "initialize") return process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 2 } }) + "\\n");
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} }) + "\\n");
});
`);

writeFileSync(path.join(fixturesDir, "fake-session-error.cjs"), `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
rl.on("line", (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  if (message.method === "initialize") return send({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: 1, authMethods: [] } });
  if (message.method === "session/new") return send({ jsonrpc: "2.0", id: message.id, error: { code: -32000, message: "profile failed to load" } });
  send({ jsonrpc: "2.0", id: message.id, result: {} });
});
`);

writeFileSync(path.join(fixturesDir, "fake-hang.cjs"), `
require("node:readline").createInterface({ input: process.stdin });
setInterval(() => {}, 1000);
`);

const require = createRequire(import.meta.url);
const probe = require(path.join(outDir, "main", "services", "acp", "common", "HarnessProbe.js"));
const registry = require(path.join(outDir, "main", "services", "acp", "common", "HarnessRegistry.js"));

const harnessFor = (script, overrides = {}) => ({
  id: "probe",
  name: "Probe Harness",
  description: "",
  command: process.execPath,
  args: [path.join(fixturesDir, script)],
  cwd: "",
  env: {},
  capabilityProfile: "generic",
  builtIn: false,
  ...overrides
});

const run = (harness, timeoutMs = 8000) => probe.probeHarnessConfiguration({
  harness,
  workspace: root,
  searchDirectories: [path.join(root, "node_modules", ".bin")],
  baseDirectory: root,
  nodeRuntimePath: process.execPath,
  environment: { ...process.env },
  timeoutMs
});

const checks = [];
const check = (name, run) => checks.push({ name, run });

// --- Harness configuration model -------------------------------------------

check("a saved verification round-trips but garbage is dropped", () => {
  const verified = registry.normalizeHarnessConfiguration({
    id: "acme", name: "Acme", command: "acme-acp",
    verification: { ok: true, checkedAt: 1700000000000, agentName: "Acme ACP", agentVersion: "1.2.3" }
  });
  assert.deepEqual(verified.verification, { ok: true, checkedAt: 1700000000000, agentName: "Acme ACP", agentVersion: "1.2.3" });
  assert.equal(registry.normalizeHarnessConfiguration({ id: "acme", command: "x", verification: { ok: "yes", checkedAt: 1 } }).verification, undefined);
  assert.equal(registry.normalizeHarnessConfiguration({ id: "acme", command: "x", verification: { ok: true, checkedAt: 0 } }).verification, undefined);
});

check("a report persists only its verdict, not the transcript", () => {
  const verification = registry.verificationFromReport({
    ok: false, checkedAt: 123, durationMs: 5,
    error: { code: "process-exited", message: "服务进程已退出（退出码 3）", nextStep: "x", stderr: "secret-looking stderr" }
  });
  assert.deepEqual(verification, { ok: false, checkedAt: 123, detail: "服务进程已退出（退出码 3）" });
  assert.ok(!JSON.stringify(verification).includes("secret-looking"));
});

check("editing launch settings invalidates a verification, renaming does not", () => {
  const saved = registry.normalizeHarnessConfiguration({ id: "acme", name: "Acme", command: "acme-acp", args: ["--stdio"], env: { A: "1", B: "2" } });
  const renamed = { ...saved, name: "Renamed", description: "changed" };
  const reorderedEnv = { ...saved, env: { B: "2", A: "1" } };
  const newArgs = { ...saved, args: ["--other"] };
  assert.equal(registry.harnessSignature(renamed), registry.harnessSignature(saved));
  assert.equal(registry.harnessSignature(reorderedEnv), registry.harnessSignature(saved));
  assert.notEqual(registry.harnessSignature(newArgs), registry.harnessSignature(saved));
});

// --- Probe outcomes ---------------------------------------------------------

check("a working server reports identity, models, reasoning and capabilities", async () => {
  const report = await run(harnessFor("fake-ok.cjs"));
  assert.equal(report.ok, true, JSON.stringify(report.error));
  assert.equal(report.agentName, "Fake ACP");
  assert.equal(report.agentVersion, "9.9.9");
  assert.equal(report.protocolVersion, 1);
  assert.deepEqual(report.models, ["DeepSeek Flash", "DeepSeek Pro"]);
  assert.deepEqual(report.reasoningEfforts, ["Low", "High"]);
  assert.deepEqual(report.capabilities, {
    additionalDirectories: true,
    systemPrompt: false,
    sessionList: true,
    sessionResume: true
  });
  assert.ok(report.durationMs >= 0);
});

check("a missing command is reported with installation guidance", async () => {
  const report = await run(harnessFor("fake-ok.cjs", { command: "definitely-not-installed-probe-acp", args: [] }));
  assert.equal(report.ok, false);
  assert.equal(report.error.code, "missing-command");
  assert.match(report.error.message, /definitely-not-installed-probe-acp/);
  assert.match(report.error.nextStep, /安装/);
});

check("a blank command is rejected before spawning", async () => {
  const report = await run(harnessFor("fake-ok.cjs", { command: "   " }));
  assert.equal(report.error.code, "invalid-config");
});

check("a missing working directory is reported, not silently replaced", async () => {
  const report = await run(harnessFor("fake-ok.cjs", { cwd: path.join(root, "definitely-missing-directory") }));
  assert.equal(report.error.code, "invalid-config");
  assert.match(report.error.message, /工作目录不存在/);
});

check("a server that exits includes its stderr and exit code", async () => {
  const report = await run(harnessFor("fake-exit.cjs"));
  assert.equal(report.ok, false);
  assert.equal(report.error.code, "process-exited");
  assert.match(report.error.message, /退出码 3/);
  assert.match(report.error.message, /missing-adapter/);
});

check("an incompatible protocol version is named explicitly", async () => {
  const report = await run(harnessFor("fake-protocol.cjs"));
  assert.equal(report.error.code, "protocol-mismatch");
  assert.match(report.error.message, /ACP 版本 2/);
  assert.equal(report.protocolVersion, undefined);
});

check("a session that cannot be created is distinct from a failed handshake", async () => {
  const report = await run(harnessFor("fake-session-error.cjs"));
  assert.equal(report.error.code, "session-failed");
  assert.match(report.error.message, /profile failed to load/);
});

check("a silent server times out instead of hanging the dialog", async () => {
  const started = Date.now();
  const report = await run(harnessFor("fake-hang.cjs"), 1200);
  assert.equal(report.error.code, "timeout");
  assert.ok(Date.now() - started < 8000, "the probe must return soon after its deadline");
});

let failures = 0;
for (const { name, run: runCheck } of checks) {
  try {
    await runCheck();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`\n${checks.length - failures}/${checks.length} Harness connectivity checks passed`);
if (failures) process.exitCode = 1;
