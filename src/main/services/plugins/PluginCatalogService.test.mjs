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

test("plugin catalog MCP creation starts disabled and supports metadata updates", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-mcp-crud-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "microlink-plugin-mcp-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const catalog = new PluginCatalogService(userData, bundled);
  t.after(() => catalog.dispose());
  await catalog.initialize();

  const created = await catalog.createPlugin({ id: "agent-notes", name: "Agent Notes", description: "A note panel." });
  const plugin = created.plugins.find(({ id }) => id === "agent-notes");
  assert.equal(plugin?.enabled, false, "new plugin code must not execute before explicit activation");
  assert.equal(plugin?.status, "stopped");
  assert.equal(await readFile(path.join(userData, "plugins", "agent-notes", "index.mjs"), "utf8").then((source) => source.includes("activate")), true);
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
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, panels: [{ id: "browser", title: "Browser", description: "", icon: "globe", hostView: "browser" }] }, pkg), /hostView/);
  assert.throws(() => parsePluginManifest({ ...pkg.microlink, mcpGroups: [{ id: "planning", name: "Planning", description: "", toolIds: ["not valid"] }] }, pkg), /tool IDs/);
  assert.throws(() => parsePluginManifest(pkg.microlink, { ...pkg, name: "" }), /package.json name/);
});

test("bundled Browser and Terminal are valid trusted package plugins", async () => {
  const root = path.resolve("assets/bundled-plugins");
  const browser = await readPluginManifest(path.join(root, "browser"), "browser", true);
  const terminal = await readPluginManifest(path.join(root, "terminal"), "terminal", true);
  assert.equal(browser.panels[0].hostView, "browser");
  assert.equal(terminal.panels[0].hostView, "terminal");
});

test("Browser and Terminal install as editable user plugins and stay deleted until explicitly restored", async (t) => {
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
  assert.deepEqual(first.getSnapshot().plugins.map(({ id, builtIn }) => [id, builtIn]), [["browser", undefined], ["terminal", undefined]]);
  await first.removePlugin("browser");
  await first.dispose();

  const restarted = new PluginCatalogService(userData, bundled);
  await restarted.initialize();
  assert.equal(restarted.getSnapshot().plugins.some(({ id }) => id === "browser"), false);
  assert.equal(restarted.getSnapshot().plugins.some(({ id }) => id === "terminal"), true);
  await restarted.installBundledPlugin("browser");
  assert.equal(restarted.getSnapshot().plugins.find(({ id }) => id === "browser")?.enabled, true);
  await assert.rejects(restarted.installBundledPlugin("browser"), /already installed/);
  await assert.rejects(restarted.installBundledPlugin("unknown"), /Unknown bundled/);
  await restarted.dispose();
});
