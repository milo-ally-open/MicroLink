/**
 * Checks the generic Harness configuration layer without launching Electron:
 * settings migration, Harness normalization and external launch resolution.
 *
 * Run with `npm run check:harness`. The TypeScript sources are compiled to
 * `out/harness-check` so the checks exercise the same code the app ships.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "out", "harness-check");
const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");

execFileSync(process.execPath, [
  tsc,
  "src/main/utils/launchCommand.ts",
  "src/main/services/acp/dsh/dshHome.ts",
  "src/shared/agentScope.ts",
  "src/main/services/acp/common/HarnessRegistry.ts",
  "src/main/services/acp/dsh/deepseekLogin.ts",
  "src/main/services/acp/codex/codexLogin.ts",
  "--outDir", outDir,
  "--module", "commonjs",
  "--target", "es2022",
  "--moduleResolution", "node",
  "--esModuleInterop",
  "--skipLibCheck",
  "--types", "node",
  "--rootDir", "src"
], { cwd: root, stdio: "inherit" });

// The generated files are CommonJS, but the repository package.json is ESM.
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "package.json"), '{"type":"commonjs"}');

const require = createRequire(import.meta.url);
const launch = require(path.join(outDir, "main", "utils", "launchCommand.js"));
const dshHome = require(path.join(outDir, "main", "services", "acp", "dsh", "dshHome.js"));
const agentScope = require(path.join(outDir, "shared", "agentScope.js"));
const registry = require(path.join(outDir, "main", "services", "acp", "common", "HarnessRegistry.js"));
const deepseekLogin = require(path.join(outDir, "main", "services", "acp", "dsh", "deepseekLogin.js"));
const codexLogin = require(path.join(outDir, "main", "services", "acp", "codex", "codexLogin.js"));

const checks = [];
const check = (name, run) => checks.push({ name, run });

// --- Harness configuration model -------------------------------------------

check("seeded Harnesses declare a capability profile and no bundled paths", () => {
  const seeds = registry.defaultHarnessConfigurations();
  assert.deepEqual(seeds.map((harness) => [harness.id, harness.command, harness.capabilityProfile]), [
    ["codex", "codex-acp", "codex"],
    ["deepseek", "dsh", "deepseek"]
  ]);
  for (const seed of seeds) {
    assert.ok(!JSON.stringify(seed).includes("node_modules"), `${seed.id} must not reference a bundled path`);
  }
});

check("unknown capability profiles degrade to generic", () => {
  assert.equal(registry.normalizeHarnessConfiguration({ id: "custom", name: "Mine", skillProfile: "codex" }).capabilityProfile, "generic");
  assert.equal(registry.defaultProfileForHarnessId("acme"), "generic");
});

check("invalid and duplicate Harness entries are rejected", () => {
  const normalized = registry.normalizeHarnessList([
    { id: "acme", name: "Acme", command: "acme-acp", args: ["--stdio"], capabilityProfile: "generic" },
    { id: "acme", name: "Duplicate", command: "other" },
    { id: "bad id!", name: "Bad" },
    null
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, "acme");
  assert.deepEqual(normalized[0].args, ["--stdio"]);
});

check("agents inherit the Harness display name and capability profile", () => {
  const harness = registry.normalizeHarnessConfiguration({ id: "acme", name: "Acme", command: "acme-acp" });
  const template = registry.agentTemplateForHarness(harness);
  assert.equal(template.harnessName, "Acme");
  assert.equal(template.harnessProfile, "generic");
  assert.deepEqual(template.capabilities.mcpServers, ["microlink_agent_communication"]);
});

// --- Settings migration -----------------------------------------------------

check("pre-v2 agent rows keep the launch command they stored", () => {
  const legacyEntry = path.join(root, "node_modules", "@agentclientprotocol", "codex-acp", "dist", "index.js");
  const migrated = registry.harnessFromLegacyAgent({ id: "codex", harnessId: "codex", command: "node", args: [legacyEntry] });
  assert.equal(migrated.id, "codex");
  assert.equal(migrated.command, "node");
  assert.deepEqual(migrated.args, [legacyEntry]);
  assert.equal(migrated.capabilityProfile, "codex");
});

check("a bare agent array migrates into Harnesses plus agents", () => {
  const entries = [
    { id: "codex", harnessId: "codex", name: "Codex", role: "OpenAI Codex", description: "", instructions: "x", model: "", command: "node", args: ["C:\\codex\\index.js"], isDefault: true },
    { id: "deepseek", harnessId: "deepseek", name: "DeepSeek Harness", role: "DeepSeek Harness", description: "", instructions: "y", model: "deepseek-flash", reasoningEffort: "high", command: "node", args: ["C:\\dsh\\bin.js", "--profile", "acp"] }
  ];
  const saved = registry.readSavedSettings(entries);
  assert.deepEqual(saved.harnesses.map((harness) => [harness.id, harness.command, harness.args.length]), [["codex", "node", 1], ["deepseek", "node", 3]]);
  const restored = registry.restoreAgentDefinitions(saved.legacyAgents, saved.harnesses, saved.harnesses.map((harness) => registry.agentTemplateForHarness(harness)));
  assert.equal(restored.length, 2);
  assert.equal(restored[0].isDefault, true);
  assert.equal(restored[1].reasoningEffort, "high");
  assert.ok(!("command" in restored[0]), "agents no longer own a command");
});

check("the legacy { workspace, agents } object map still resolves Harness ids", () => {
  const saved = registry.readSavedSettings({ workspace: root, agents: { codex: { name: "Codex", command: "node", args: ["C:\\codex\\index.js"] } } });
  assert.deepEqual(saved.harnesses.map((harness) => harness.id), ["codex", "deepseek"]);
  assert.equal(saved.harnesses[0].command, "node");
  assert.equal(saved.legacyAgents[0].harnessId, "codex");
});

check("a v2 envelope restores custom Harnesses and drops orphaned agents", () => {
  const acme = registry.normalizeHarnessConfiguration({ id: "acme", name: "Acme", command: "acme-acp", capabilityProfile: "generic" });
  const saved = registry.readSavedSettings({
    version: 2,
    harnesses: [acme],
    agents: [
      { id: "acme-1", harnessId: "acme", name: "Acme One", role: "Helper", description: "", instructions: "", model: "" },
      { id: "ghost", harnessId: "deleted-harness", name: "Ghost", role: "X", description: "", instructions: "", model: "" }
    ]
  });
  const restored = registry.restoreAgentDefinitions(saved.legacyAgents, saved.harnesses, saved.harnesses.map((harness) => registry.agentTemplateForHarness(harness)));
  assert.deepEqual(restored.map((agent) => agent.id), ["acme-1"]);
});

check("an empty Harness list falls back to the seeded defaults", () => {
  assert.deepEqual(registry.readSavedSettings({ version: 2, harnesses: [], agents: [] }).harnesses.map((harness) => harness.id), ["codex", "deepseek"]);
});

check("duplicate agent ids collapse to the first row", () => {
  const seeds = registry.defaultHarnessConfigurations();
  const restored = registry.restoreAgentDefinitions([
    { id: "codex", harnessId: "codex", name: "First", role: "r", description: "", instructions: "", model: "" },
    { id: "codex", harnessId: "codex", name: "Second", role: "r", description: "", instructions: "", model: "" }
  ], seeds, seeds.map((harness) => registry.agentTemplateForHarness(harness)));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].name, "First");
});

// --- DeepSeek Harness home isolation ---------------------------------------

check("the DSH home defaults inside MicroLink's data directory", () => {
  const harness = registry.normalizeHarnessConfiguration({ id: "deepseek", name: "DeepSeek Harness", command: "dsh", capabilityProfile: "deepseek" });
  assert.equal(dshHome.resolveHarnessDshHome(harness, "C:\\data"), path.join("C:\\data", "dsh-home"));
});

check("a Harness DSH_HOME overrides the default and blank values are ignored", () => {
  const harness = registry.normalizeHarnessConfiguration({ id: "deepseek", name: "DeepSeek Harness", command: "dsh", capabilityProfile: "deepseek" });
  assert.equal(dshHome.resolveHarnessDshHome({ ...harness, env: { DSH_HOME: "D:\\custom" } }, "C:\\data"), "D:\\custom");
  assert.equal(dshHome.resolveHarnessDshHome({ ...harness, env: { DSH_HOME: "   " } }, "C:\\data"), path.join("C:\\data", "dsh-home"));
  assert.equal(dshHome.resolveHarnessDshHome(undefined, "C:\\data"), path.join("C:\\data", "dsh-home"));
});

check("the user's dsh home still honors DSH_HOME", () => {
  assert.equal(dshHome.resolveUserDshHome({ DSH_HOME: "D:\\custom" }), "D:\\custom");
  assert.equal(dshHome.resolveUserDshHome({ DSH_HOME: " " }), path.join(homedir(), ".dsh"));
  assert.equal(dshHome.resolveUserDshHome({}), path.join(homedir(), ".dsh"));
});

check("agent permissions use the three dsh modes and reject unknown values", () => {
  assert.deepEqual(registry.normalizeAgentPermission(undefined), { mode: "workspace-write", readOnlyFolders: [] });
  assert.deepEqual(registry.normalizeAgentPermission({ mode: "read-only", readOnlyFolders: ["C:\\a", "C:\\a", "", 5] }), { mode: "read-only", readOnlyFolders: ["C:\\a"] });
  assert.equal(registry.normalizeAgentPermission({ mode: "weird" }).mode, "workspace-write");
  assert.equal(registry.normalizeAgentPermission({ scope: "primary-only" }).mode, "workspace-write", "legacy scope rows fall back to the dsh default");
});

// --- DeepSeek sign-in through the dsh web profile ---------------------------

check("the web sign-in swaps the profile and drops ACP-only patches", () => {
  assert.deepEqual(
    deepseekLogin.deepseekWebArgs(["--profile", "acp", "--patch", "C:\\patch.yml"]),
    ["--profile", "web", "--host", "127.0.0.1", "--port", "0", "--no-open"]
  );
  assert.deepEqual(
    deepseekLogin.deepseekWebArgs(["--profile=acp", "--verbose"]),
    ["--profile=web", "--verbose", "--host", "127.0.0.1", "--port", "0", "--no-open"]
  );
  assert.throws(() => deepseekLogin.deepseekWebArgs(["--verbose"]), /--profile/);
});

check("only a loopback dsh web address may be opened", () => {
  assert.equal(deepseekLogin.isLoopbackWebUrl("http://127.0.0.1:58391/?token=abc"), true);
  assert.equal(deepseekLogin.isLoopbackWebUrl("http://localhost:1234/"), true);
  assert.equal(deepseekLogin.isLoopbackWebUrl("https://127.0.0.1:1234/"), false);
  assert.equal(deepseekLogin.isLoopbackWebUrl("http://example.com:1234/"), false);
  assert.equal(deepseekLogin.isLoopbackWebUrl("not a url"), false);
});

check("the Codex device-code output yields the URL and the one-time code", () => {
  const output = [
    "Welcome to Codex [v\u001b[90m0.171.0\u001b[0m]",
    "1. Open this link in your browser and sign in to your account",
    "   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m",
    "2. Enter this one-time code \u001b[90m(expires in 15 minutes)\u001b[0m",
    "   \u001b[94m1KR1-P4JR9\u001b[0m"
  ].join("\n");
  const parsed = codexLogin.parseCodexLogin(output);
  assert.equal(parsed.url, "https://auth.openai.com/codex/device");
  assert.equal(parsed.code, "1KR1-P4JR9");
  assert.equal(codexLogin.stripAnsi("\u001b[90mx\u001b[0m"), "x");
  assert.deepEqual(codexLogin.parseCodexLogin("no instructions yet"), {});
});

check("the credential store reports an account grant without exposing the token", () => {  const signedOut = [
    "version: 1",
    "records:",
    "  client-connection/browser-session:",
    "    kind: secret",
    "    payload:",
    "      version: 1",
    "      secret: browser-token"
  ].join("\n");
  const signedIn = [
    "version: 1",
    "records:",
    "  client-connection/browser-session:",
    "    kind: secret",
    "    payload:",
    "      version: 1",
    "      secret: browser-token",
    "  deepseek-account-platform/default:",
    "    kind: secret",
    "    payload:",
    "      version: 1",
    "      token: account-token-a",
    "      issuer: https://platform.deepseek.com"
  ].join("\n");
  const otherToken = signedIn.replace("account-token-a", "account-token-b");

  const absent = deepseekLogin.accountGrantFromCredentials(signedOut);
  assert.equal(absent.signedIn, false);
  const present = deepseekLogin.accountGrantFromCredentials(signedIn);
  assert.equal(present.signedIn, true);
  assert.match(present.fingerprint, /^[a-f0-9]{64}$/);
  assert.notEqual(present.fingerprint, deepseekLogin.accountGrantFromCredentials(otherToken).fingerprint);
  assert.notEqual(present.fingerprint, absent.fingerprint);
});

// --- Session scope declaration ----------------------------------------------

check("only the primary folder is declared when additionalDirectories is unsupported", () => {
  const scope = agentScope.declareSessionScope(["C:\\a", "C:\\b", "C:\\c"], false);
  assert.equal(scope.cwd, "C:\\a");
  assert.deepEqual(scope.additionalDirectories, []);
  assert.deepEqual(scope.undeclaredDirectories, ["C:\\b", "C:\\c"]);
});

check("advertised additionalDirectories receive the remaining folders", () => {
  const scope = agentScope.declareSessionScope(["C:\\a", "C:\\b"], true);
  assert.equal(scope.cwd, "C:\\a");
  assert.deepEqual(scope.additionalDirectories, ["C:\\b"]);
  assert.deepEqual(scope.undeclaredDirectories, []);
});

check("a single folder workspace never produces additional or undeclared roots", () => {
  for (const supported of [true, false]) {
    const scope = agentScope.declareSessionScope(["C:\\only"], supported);
    assert.equal(scope.cwd, "C:\\only");
    assert.deepEqual(scope.additionalDirectories, []);
    assert.deepEqual(scope.undeclaredDirectories, []);
  }
});

// --- External launch resolution --------------------------------------------

const binDir = path.join(root, "node_modules", ".bin");
const hasBundledShims = existsSync(path.join(binDir, process.platform === "win32" ? "codex-acp.cmd" : "codex-acp"));

check("a missing Harness command reports an actionable error", () => {
  const seeds = registry.defaultHarnessConfigurations();
  const resolution = launch.buildLaunchCommand(
    { ...seeds[0], command: "definitely-not-installed-acp", args: [] },
    { searchDirectories: [binDir], baseDirectory: root, nodeRuntimePath: null }
  );
  assert.equal(resolution.launch, null);
  assert.match(resolution.error, /definitely-not-installed-acp/);
  assert.match(resolution.error, /PATH/);
});

check("node Harnesses require a compatible runtime and keep their arguments", () => {
  const harness = { ...registry.defaultHarnessConfigurations()[0], command: "node", args: ["C:\\adapter\\index.js", "--flag"] };
  const withoutRuntime = launch.buildLaunchCommand(harness, { searchDirectories: [], baseDirectory: root, nodeRuntimePath: null });
  assert.match(withoutRuntime.error, /Node\.js/);
  const withRuntime = launch.buildLaunchCommand(harness, { searchDirectories: [], baseDirectory: root, nodeRuntimePath: "C:\\node\\node.exe" });
  assert.deepEqual(withRuntime.launch.args, ["C:\\adapter\\index.js", "--flag"]);
  assert.equal(withRuntime.launch.command, "C:\\node\\node.exe");
});

if (hasBundledShims) {
  check("a bare command resolves to the installed launcher", () => {
    const resolved = launch.resolveExecutable("codex-acp", [binDir], root);
    assert.ok(resolved, "codex-acp should resolve from the search directories");
    if (process.platform === "win32") assert.match(resolved, /codex-acp\.cmd$/i);
    else assert.match(resolved, /codex-acp$/);
  });
}

if (hasBundledShims && process.platform === "win32") {
  check("Windows .cmd launchers run through cmd.exe with verbatim arguments", () => {
    const resolution = launch.buildLaunchCommand(registry.defaultHarnessConfigurations()[0], {
      searchDirectories: [binDir],
      baseDirectory: root,
      nodeRuntimePath: "C:\\node\\node.exe"
    });
    assert.equal(resolution.error, "");
    assert.equal(resolution.launch.windowsVerbatimArguments, true);
    assert.match(resolution.launch.command, /cmd\.exe$/i);
    assert.ok(resolution.launch.args.join(" ").includes("codex-acp.cmd"));
  });
}

check("launch environment merges Harness env and prepends PATH entries", () => {
  const harness = { ...registry.defaultHarnessConfigurations()[0], env: { CODEX_HOME: "C:\\h", PATH: "C:\\custom\\bin" } };
  const environment = launch.buildLaunchEnvironment({ PATH: "C:\\Windows\\System32", HOME: "C:\\Users\\me" }, harness, ["C:\\extra\\bin"]);
  assert.equal(environment.CODEX_HOME, "C:\\h");
  assert.equal(environment.HOME, "C:\\Users\\me");
  const pathEntries = environment.PATH.split(path.delimiter);
  assert.equal(pathEntries[0], "C:\\custom\\bin");
  assert.ok(pathEntries.includes("C:\\extra\\bin"));
  assert.ok(pathEntries.includes("C:\\Windows\\System32"));
});

let failures = 0;
for (const { name, run } of checks) {
  try {
    run();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`\n${checks.length - failures}/${checks.length} harness configuration checks passed`);
if (failures) process.exitCode = 1;
