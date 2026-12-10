import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PluginCatalogService } from "./PluginCatalogService.ts";
import { PluginRuntimeService } from "./PluginRuntimeService.ts";
import { discoverVibeStudioPluginSkillRoots, parsePluginManifest, readPluginManifest } from "./pluginManifest.ts";

function packageJson(overrides = {}) {
  return {
    name: "@test/sample-plugin",
    version: "1.0.0",
    type: "module",
    main: "index.mjs",
    vibestudio: {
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
  api.log("info", "plugin initialized");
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
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-catalog-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "skills", "helper"), { recursive: true });
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await mkdir(path.join(folder, "skills"), { recursive: true });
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
  assert.equal(plugin?.logs?.some(({ message }) => message === "plugin initialized"), true, "plugin backend logs are included in the settings snapshot");
  assert.deepEqual(runtime.listTools().map(({ pluginId, id }) => [pluginId, id]), [["sample-plugin", "sample-tool"]]);
  assert.deepEqual(await runtime.invokeAction("sample-plugin", "greet", { who: "Milo" }), { greeting: "hello", input: { who: "Milo" } });
  assert.deepEqual(await runtime.invokeTool("sample-plugin", "sample-tool", { name: "Milo" }), { greeting: "hello", name: "Milo" });
  assert.deepEqual(await discoverVibeStudioPluginSkillRoots(userData), [{ path: path.join(folder, "skills"), id: "sample-plugin", name: "Sample Plugin", version: "1.0.0" }]);

  let latest = catalog.getSnapshot();
  catalog.subscribe((snapshot) => { latest = snapshot; });
  await writeFile(path.join(folder, "index.mjs"), pluginSource("Updated tool description"));
  await waitFor(() => latest.plugins.find(({ id }) => id === "sample-plugin")?.status === "running" && runtime.listTools()[0]?.description === "Updated tool description");
  assert.equal(await runtime.invokeTool("sample-plugin", "sample-tool", { name: "reload" }).then((value) => value.name), "reload");

  await writeFile(path.join(folder, "index.mjs"), `throw new Error("broken update");`);
  await waitFor(() => {
    const active = latest.plugins.find(({ id }) => id === "sample-plugin");
    return active?.status === "running" && /broken update/.test(active.error ?? "");
  });
  assert.deepEqual(runtime.listTools().map(({ id }) => id), ["sample-tool"], "failed update preserves the previous MCP registration");
  assert.equal((await runtime.invokeTool("sample-plugin", "sample-tool", { name: "rollback" })).name, "rollback", "failed update leaves the previous process usable");

  await catalog.setEnabled("sample-plugin", false);
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.status, "stopped");
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.enabled, false);
  assert.deepEqual(runtime.listTools(), []);
  assert.deepEqual(await discoverVibeStudioPluginSkillRoots(userData), []);
  const stored = JSON.parse(await readFile(path.join(userData, "plugins.json"), "utf8"));
  assert.equal(stored.enabled["sample-plugin"], false);
});

test("removing a plugin package stops its process and withdraws its tools", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-remove-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-bundled-"));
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
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-contract-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-contract-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await mkdir(path.join(folder, "skills"), { recursive: true });
  await writeFile(path.join(folder, "package.json"), JSON.stringify(packageJson({ vibestudio: {
    ...packageJson().vibestudio,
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

test("plugin catalog creates a minimal Node.js package without forcing a Renderer, MCP group, or Skill", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-mcp-crud-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-mcp-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  const catalog = new PluginCatalogService(userData, bundled, runtime);
  t.after(() => catalog.dispose());
  await catalog.initialize();

  const created = await catalog.createPlugin({ id: "agent-notes", name: "Agent Notes", description: "A note panel." });
  const plugin = created.plugins.find(({ id }) => id === "agent-notes");
  assert.equal(plugin?.enabled, true, "new packages hot-start when created");
  assert.equal(plugin?.status, "running", JSON.stringify(plugin));
  assert.deepEqual(plugin?.panels, []);
  assert.equal(plugin?.mcpGroups, undefined);
  const packageRoot = path.join(userData, "plugins", "agent-notes");
  const packageManifest = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
  const backend = await readFile(path.join(packageRoot, "index.mjs"), "utf8");
  assert.equal(packageManifest.vibestudio.panels, undefined);
  assert.equal(packageManifest.vibestudio.mcpGroups, undefined);
  assert.match(backend, /export async function activate\(api\)/);
  assert.match(backend, /api\.log\("info"/);
  const updated = await catalog.updatePlugin({ id: "agent-notes", description: "A refreshed note panel." });
  assert.equal(updated.plugins.find(({ id }) => id === "agent-notes")?.description, "A refreshed note panel.");
  assert.equal((await catalog.getPlugin("agent-notes")).name, "Agent Notes");
  await assert.rejects(catalog.createPlugin({ id: "agent-notes", name: "Duplicate", description: "" }), /already installed/i);
});


test("plugin package manifests validate executable entries, panels, and Skill MCP associations", () => {
  const pkg = packageJson();
  assert.equal(parsePluginManifest(pkg.vibestudio, pkg).main, "index.mjs");
  assert.deepEqual(parsePluginManifest({ ...pkg.vibestudio, panels: undefined, mcpGroups: undefined }, pkg).panels, [], "VibeStudio UI and Agent tools are optional package contributions.");
  assert.deepEqual(parsePluginManifest(pkg.vibestudio, pkg).mcpGroups[0].toolIds, ["sample-tool"]);
  assert.throws(() => parsePluginManifest(pkg.vibestudio, { ...pkg, main: "../outside.mjs" }), /main/);
  assert.throws(() => parsePluginManifest({ ...pkg.vibestudio, skillsDirectory: "../outside" }, pkg), /relative path/);
  assert.throws(() => parsePluginManifest({ ...pkg.vibestudio, panels: [{ ...pkg.vibestudio.panels[0], entry: "../outside.html" }] }, pkg), /Panel entry/);
  assert.throws(() => parsePluginManifest({ ...pkg.vibestudio, panels: [{ id: "browser", title: "Browser", description: "", icon: "globe", hostView: "browser" }] }, pkg), /hostView/);
  assert.throws(() => parsePluginManifest({ ...pkg.vibestudio, mcpGroups: [{ id: "planning", name: "Planning", description: "", toolIds: ["not valid"] }] }, pkg), /tool IDs/);
  assert.throws(() => parsePluginManifest({ ...pkg.vibestudio, mcpGroups: [pkg.vibestudio.mcpGroups[0], { ...pkg.vibestudio.mcpGroups[0], id: "another-group" }] }, pkg), /exactly one MCP group/);
  assert.throws(() => parsePluginManifest(pkg.vibestudio, { ...pkg, name: "" }), /package.json name/);
  assert.equal(parsePluginManifest({ ...pkg.vibestudio, icon: "./assets/weather.svg" }, pkg).icon, "./assets/weather.svg", "authors may supply their own plugin icon asset");
  const rendererPackage = packageJson();
  rendererPackage.vibestudio.renderer = { entry: "renderer/index.js" };
  rendererPackage.vibestudio.panels = [{ id: "browser", title: "Browser", description: "Embedded browser", icon: "globe" }];
  assert.deepEqual(parsePluginManifest(rendererPackage.vibestudio, rendererPackage).renderer, { entry: "renderer/index.js" }, "shell UI modules may implement panel metadata without a legacy iframe entry");
  assert.throws(() => parsePluginManifest({ ...rendererPackage.vibestudio, renderer: { entry: "../outside.js" } }, rendererPackage), /renderer.entry/);
});

test("plugin manifest requires the hot-loaded Renderer entry to stay inside the package", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-renderer-manifest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "renderer"), { recursive: true });
  await mkdir(path.join(root, "skills"), { recursive: true });
  await writeFile(path.join(root, "index.mjs"), "export function activate() {}\n");
  await writeFile(path.join(root, "renderer", "index.js"), "export function activate() {}\n");
  const pkg = packageJson();
  pkg.vibestudio.renderer = { entry: "renderer/index.js" };
  pkg.vibestudio.panels = [{ id: "dashboard", title: "Dashboard", description: "", icon: "globe" }];
  await writeFile(path.join(root, "package.json"), JSON.stringify(pkg));
  assert.deepEqual((await readPluginManifest(root, "sample-plugin")).renderer, pkg.vibestudio.renderer);
  pkg.vibestudio.renderer.entry = "renderer/missing.js";
  await writeFile(path.join(root, "package.json"), JSON.stringify(pkg));
  await assert.rejects(readPluginManifest(root, "sample-plugin"), /Renderer entry/);
});

test("legacy MicroLink package metadata loads and is canonicalized when edited", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-legacy-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-legacy-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(path.join(folder, "ui"), { recursive: true });
  await mkdir(path.join(folder, "skills"), { recursive: true });
  await writeFile(path.join(folder, "ui", "index.html"), "<!doctype html><h1>Legacy plugin</h1>");
  const legacy = packageJson();
  legacy.microlink = legacy.vibestudio;
  delete legacy.vibestudio;
  await writeFile(path.join(folder, "package.json"), JSON.stringify(legacy));
  await writeFile(path.join(folder, "index.mjs"), pluginSource());
  const catalog = new PluginCatalogService(userData, bundled);
  t.after(() => catalog.dispose());
  await catalog.initialize();
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.name, "Sample Plugin", JSON.stringify(catalog.getSnapshot().plugins));
  await catalog.updatePlugin({ id: "sample-plugin", description: "Updated description" });
  const saved = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
  assert.equal(saved.vibestudio.description, "Updated description");
  assert.equal("microlink" in saved, false);
});

test("manual plugin refresh restarts only the selected package and re-registers its MCP tools", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-refresh-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-refresh-bundled-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  const folder = path.join(userData, "plugins", "sample-plugin");
  await mkdir(folder, { recursive: true });
  const manifest = packageJson({ vibestudio: { ...packageJson().vibestudio, panels: [], skillsDirectory: undefined, mcpGroups: [{ id: "test", name: "Test", description: "Refresh test", toolIds: ["sample-tool"] }] } });
  await writeFile(path.join(folder, "package.json"), JSON.stringify(manifest));
  await writeFile(path.join(folder, "index.mjs"), `export function activate(api) { let calls = 0; api.registerTool({ id: "sample-tool", name: "Sample", description: "Test", inputSchema: { type: "object" } }, () => ({ calls: ++calls })); }`);
  const runtime = new PluginRuntimeService({ nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" }, hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts") });
  const catalog = new PluginCatalogService(userData, bundled, runtime);
  t.after(() => catalog.dispose());
  await catalog.initialize();
  assert.deepEqual(await runtime.invokeTool("sample-plugin", "sample-tool", {}), { calls: 1 });
  await catalog.refreshPlugin("sample-plugin");
  assert.equal(catalog.getSnapshot().plugins.find(({ id }) => id === "sample-plugin")?.status, "running");
  assert.deepEqual(await runtime.invokeTool("sample-plugin", "sample-tool", {}), { calls: 1 }, "the new process registers the new tool handler");
});

test("bundled Browser and Terminal are valid trusted package plugins", async () => {
  const root = path.resolve("assets/bundled-plugins");
  const browser = await readPluginManifest(path.join(root, "browser"), "browser", true);
  const terminal = await readPluginManifest(path.join(root, "terminal"), "terminal", true);
  assert.equal(browser.panels[0].hostView, "browser");
  assert.equal(terminal.panels[0].hostView, "terminal");
});

test("Browser and Terminal stay project-owned, enabled, and cannot be removed", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-defaults-"));
  const bundled = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-defaults-source-"));
  t.after(async () => { await rm(userData, { recursive: true, force: true }); await rm(bundled, { recursive: true, force: true }); });
  for (const id of ["browser", "terminal"]) {
    const folder = path.join(bundled, id);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "package.json"), JSON.stringify({
      name: `@vibestudio/${id}-plugin`, version: "1.0.0", type: "module", main: "index.mjs",
      vibestudio: { apiVersion: 1, id, name: id, description: "Bundled host panel", icon: id === "browser" ? "globe" : "terminal", panels: [{ id, title: id, description: "", icon: id === "browser" ? "globe" : "terminal", hostView: id }] }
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
