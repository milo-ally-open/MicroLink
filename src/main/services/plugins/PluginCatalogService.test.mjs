import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PluginCatalogService } from "./PluginCatalogService.ts";
import { PluginRuntimeService } from "./PluginRuntimeService.ts";
import { discoverMicroLinkPluginSkillRoots, parsePluginManifest, readPluginManifest } from "./pluginManifest.ts";

function packageJson(overrides = {}) {
  return {
    name: "@test/sample-plugin",
    version: "1.0.0",
    type: "module",
    main: "index.mjs",
    microlink: {
      apiVersion: 1,
      id: "sample-plugin",
      name: "Sample Plugin",
      description: "A plugin used to test lifecycle behavior.",
      icon: "puzzle",
      panels: [{ id: "overview", title: "Overview", description: "Panel", icon: "puzzle", entry: "ui/index.html" }],
      skillsDirectory: "skills",
      mcpGroups: [{ id: "planning", name: "Planning", description: "Coordinate work", toolIds: ["sample-tool"] }],
      dependencies: []
    },
    ...overrides
  };
}

function pluginSource(description = "Sample tool") {
  return `export function activate(api) {
  api.registerAction("greet", async (input) => ({ greeting: "hello", input }));
  api.registerTool({ id: "sample-tool", name: "Sample tool", description: ${JSON.stringify(description)}, inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false } }, async (input) => ({ greeting: "hello", name: input.name }));
}`;
}

async function waitFor(predicate, timeoutMs = 6000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail("Timed out waiting for plugin lifecycle update.");
}

test("Node package plugins start, invoke actions and MCP tools, hot reload, and stop", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-catalog-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "skills", "helper"), { recursive: true });
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await mkdir(path.join(folder, "skills"), { recursive: true });
  await writeFile(path.join(folder, "package.json"), JSON.stringify(packageJson()));
  await writeFile(path.join(folder, "index.mjs"), pluginSource());
  await writeFile(path.join(folder, "ui", "index.html"), "<!doctype html><h1>Plugin</h1>");
  await writeFile(path.join(folder, "skills", "helper", "SKILL.md"), "---\nname: Helper\ndescription: Test skill\n---\nHelp.");

  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  const catalog = new PluginCatalogService(userData, bundled, runtime);
  t.after(() => catalog.dispose());
  await catalog.initialize();

  let plugin = catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin");
  assert.equal(plugin?.status, "running", JSON.stringify(plugin));
  assert.equal(plugin?.enabled, true);
  assert.deepEqual(runtime.listTools().map(({ pluginId, id }) => [pluginId, id]), [["sample-plugin", "sample-tool"]]);
  assert.deepEqual(await runtime.invokeAction("sample-plugin", "greet", { who: "Milo" }), { greeting: "hello", input: { who: "Milo" } });
  assert.deepEqual(await runtime.invokeTool("sample-plugin", "sample-tool", { name: "Milo" }), { greeting: "hello", name: "Milo" });
  assert.deepEqual(await discoverMicroLinkPluginSkillRoots(userData), [{ path: path.join(folder, "skills"), id: "sample-plugin", name: "Sample Plugin", version: "1.0.0" }]);

  let latest = catalog.getSnapshot();
  catalog.subscribe((snapshot) => { latest = snapshot; });
  await writeFile(path.join(folder, "index.mjs"), pluginSource("Updated tool description"));
  await waitFor(() => latest.plugins.find(({ id }) => id === "sample-plugin")?.status === "running" && runtime.listTools()[0]?.description === "Updated tool description");
  assert.equal(await runtime.invokeTool("sample-plugin", "sample-tool", { name: "reload" }).then((value) => value.name), "reload");

  await catalog.setEnabled("sample-plugin", false);
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.status, "stopped");
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.enabled, false);
  assert.deepEqual(runtime.listTools(), []);
  assert.deepEqual(await discoverMicroLinkPluginSkillRoots(userData), []);
  const stored = JSON.parse(await readFile(path.join(userData, "plugins.json"), "utf8"));
  assert.equal(stored.enabled["sample-plugin"], false);
});

test("removing a plugin package stops its process and withdraws its tools", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-remove-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "skills", "helper"), { recursive: true });
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await writeFile(path.join(folder, "package.json"), JSON.stringify(packageJson()));
  await writeFile(path.join(folder, "index.mjs"), pluginSource());
  await writeFile(path.join(folder, "ui", "index.html"), "<!doctype html><h1>Plugin</h1>");
  await writeFile(path.join(folder, "skills", "helper", "SKILL.md"), "---\nname: Helper\ndescription: Test skill\n---\nHelp.");

  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  const catalog = new PluginCatalogService(userData, bundled, runtime);
  t.after(() => catalog.dispose());
  await catalog.initialize();
  assert.equal(runtime.hasPlugin("sample-plugin"), true);

  await rm(folder, { recursive: true, force: true });
  await waitFor(() => catalog.getSnapshot().plugins.every(({ id }) => id !== "sample-plugin") && !runtime.hasPlugin("sample-plugin"));
  assert.deepEqual(runtime.listTools(), []);
});

test("plugin startup rejects MCP tools that do not match the declared MCP group", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-contract-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-contract-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await mkdir(path.join(folder, "skills"), { recursive: true });
  await writeFile(path.join(folder, "package.json"), JSON.stringify(packageJson({ microlink: {
    ...packageJson().microlink,
    packageContractVersion: 1,
    mcpGroups: [{ id: "planning", name: "Planning", description: "Coordinate work", toolIds: ["different-tool"] }]
  } })));
  await writeFile(path.join(folder, "index.mjs"), pluginSource());
  await writeFile(path.join(folder, "ui", "index.html"), "<!doctype html><h1>Plugin</h1>");
  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  t.after(() => runtime.dispose());
  const manifest = await readPluginManifest(folder, "sample-plugin");
  await assert.rejects(runtime.activate(manifest, folder), /MCP group contract is invalid.*different-tool.*sample-tool/);
  assert.equal(runtime.hasPlugin("sample-plugin"), false);
  assert.deepEqual(runtime.listTools(), []);
});

test("plugin catalog MCP creation scaffolds a paired Renderer/backend package and hot-starts it", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-mcp-crud-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-mcp-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  const catalog = new PluginCatalogService(userData, bundled, runtime);
  t.after(() => catalog.dispose());
  await catalog.initialize();

  const created = await catalog.createPlugin({ id: "agent-notes", name: "Agent Notes", description: "A note panel." });
  const plugin = created.plugins.find(({ id }) => id === "agent-notes");
  assert.equal(plugin?.enabled, true, "new packages hot-start when created");
  assert.equal(plugin?.status, "running", JSON.stringify(plugin));
  assert.deepEqual(plugin?.panels.map(({ entry }) => entry), ["renderer/index.html"]);
  assert.deepEqual(plugin?.mcpGroups?.map(({ id, toolIds }) => [id, toolIds]), [["core", ["get-status"]]]);
  const packageRoot = path.join(userData, "plugins", "agent-notes");
  const packageManifest = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
  const backend = await readFile(path.join(packageRoot, "index.mjs"), "utf8");
  const panelHtml = await readFile(path.join(packageRoot, "renderer", "index.html"), "utf8");
  const panelScript = await readFile(path.join(packageRoot, "renderer", "index.js"), "utf8");
  const skill = await readFile(path.join(packageRoot, "skills", "agent-notes", "SKILL.md"), "utf8");
  assert.equal(packageManifest.microlink.panels[0].entry, "renderer/index.html");
  assert.equal(packageManifest.microlink.packageContractVersion, 1);
  assert.match(backend, /api\.registerAction\("get-status"/);
  assert.match(backend, /api\.registerTool\([\s\S]*id: "get-status"/);
  assert.match(panelHtml, /renderer|<script type="module" src="\.\/index\.js"/);
  assert.match(panelScript, /type: "invoke-action"[\s\S]*actionId: "get-status"/);
  assert.match(skill, /microlink-mcp-group: agent-notes\/core/);
  assert.match(skill, /get-status/);
  assert.deepEqual(await runtime.invokeAction("agent-notes", "get-status", {}), { pluginId: "agent-notes", status: "ready" });
  assert.deepEqual(await runtime.invokeTool("agent-notes", "get-status", {}), { pluginId: "agent-notes", status: "ready" });
  const updated = await catalog.updatePlugin({ id: "agent-notes", description: "A refreshed note panel." });
  assert.equal(updated.plugins.find(({ id }) => id === "agent-notes")?.description, "A refreshed note panel.");
  assert.equal((await catalog.getPlugin("agent-notes")).name, "Agent Notes");
  await assert.rejects(catalog.createPlugin({ id: "agent-notes", name: "Duplicate", description: "" }), /already installed/i);
});


test("plugin package manifests validate executable entries, panels, and Skill MCP associations", () => {
  const pkg = packageJson();
  assert.equal(parsePluginManifest(pkg.microlink, pkg).main, "index.mjs");
  assert.deepEqual(parsePluginManifest(pkg.microlink, pkg).mcpGroups[0].toolIds, ["sample-tool"]);
  assert.throws(() => parsePluginManifest(pkg.microlink, { ...pkg, main: "../outside.mjs" }), /main/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, skillsDirectory: "../outside" }, pkg), /relative path/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, panels: [{ ...pkg.microlink.panels[0], entry: "../outside.html" }] }, pkg), /Panel entry/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, packageContractVersion: 1, panels: [] }, pkg), /at least one Renderer panel/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, panels: [{ id: "browser", title: "Browser", description: "", icon: "globe", hostView: "browser" }] }, pkg), /hostView/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, mcpGroups: [{ id: "planning", name: "Planning", description: "", toolIds: ["not valid"] }] }, pkg), /tool IDs/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, mcpGroups: [pkg.microlink.mcpGroups[0], { ...pkg.microlink.mcpGroups[0], id: "another-group" }] }, pkg), /exactly one MCP group/);
  assert.throws(() => parsePluginManifest(pkg.microlink, { ...pkg, name: "" }), /package.json name/);
});

test("bundled Browser and Terminal are valid trusted package plugins", async () => {
  const root = path.resolve("assets/bundled-plugins");
  const browser = await readPluginManifest(path.join(root, "browser"), "browser", true);
  const terminal = await readPluginManifest(path.join(root, "terminal"), "terminal", true);
  assert.equal(browser.panels[0].hostView, "browser");
  assert.equal(terminal.panels[0].hostView, "terminal");
});

test("Browser and Terminal stay project-owned, enabled, and cannot be removed", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-defaults-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-defaults-source-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  for (const id of ["browser", "terminal"]) {
    const folder = path.join(bundled, id);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "package.json"), JSON.stringify({
      name: `@microlink/${id}-plugin`, version: "1.0.0", type: "module", main: "index.mjs",
      microlink: { apiVersion: 1, id, name: id, description: "Bundled host panel", icon: id === "browser" ? "globe" : "terminal", panels: [{ id, title: id, description: "", icon: id === "browser" ? "globe" : "terminal", hostView: id }] }
    }));
    await writeFile(path.join(folder, "index.mjs"), "export async function activate() {}\n");
  }
  const first = new PluginCatalogService(userData, bundled);
  await first.initialize();
  assert.deepEqual(first.getSnapshot().plugins.map(({ id, builtIn, enabled }) => [id, builtIn, enabled]), [["browser", true, true], ["terminal", true, true]]);
  await assert.rejects(first.removePlugin("browser"), /cannot be removed/i);
  await assert.rejects(first.setEnabled("terminal", false), /cannot be disabled/i);
  await first.dispose();

  const restarted = new PluginCatalogService(userData, bundled);
  await restarted.initialize();
  assert.deepEqual(restarted.getSnapshot().plugins.map(({ id, builtIn, enabled }) => [id, builtIn, enabled]), [["browser", true, true], ["terminal", true, true]]);
  await restarted.dispose();
});
