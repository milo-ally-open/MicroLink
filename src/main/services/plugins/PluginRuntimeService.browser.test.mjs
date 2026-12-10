import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PluginRuntimeService } from "./PluginRuntimeService.ts";

test("plugin backend can request only declared HTTPS origins in VibeStudio Browser", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-browser-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, "package.json"), JSON.stringify({ type: "module", main: "index.mjs" }));
  await writeFile(path.join(directory, "index.mjs"), `export function activate(api) {
  api.registerTool({
    id: "open-browser",
    name: "Open Browser",
    description: "Request a VibeStudio Browser navigation.",
    inputSchema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false }
  }, async (input) => api.openBrowser(input.url));
}
`);

  const runtime = new PluginRuntimeService({
    nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" },
    hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts")
  });
  t.after(() => runtime.dispose());
  const events = [];
  runtime.subscribe((event) => events.push(event));
  await runtime.activate({
    apiVersion: 1,
    packageContractVersion: 1,
    id: "browser-bridge-test",
    name: "Browser Bridge Test",
    version: "0.1.0",
    description: "Test package",
    icon: "globe",
    main: "index.mjs",
    panels: [],
    mcpGroups: [{ id: "browser", name: "Browser", description: "Browser request test", toolIds: ["open-browser"] }],
    browserOrigins: ["https://tg.zcst.edu.cn"]
  }, directory);

  const result = await runtime.invokeTool("browser-bridge-test", "open-browser", { url: "https://tg.zcst.edu.cn/course/1" });
  assert.deepEqual(result, { queued: true, url: "https://tg.zcst.edu.cn/course/1" });
  assert.deepEqual(events.filter((event) => event.type === "browser-open-request").map(({ pluginId, url }) => ({ pluginId, url })), [
    { pluginId: "browser-bridge-test", url: "https://tg.zcst.edu.cn/course/1" }
  ]);
  await assert.rejects(runtime.invokeTool("browser-bridge-test", "open-browser", { url: "https://example.com/" }), /has not declared permission/);
  await assert.rejects(runtime.invokeTool("browser-bridge-test", "open-browser", { url: "http://tg.zcst.edu.cn/" }), /only accepts HTTPS/);
});

test("failed plugin hot reload keeps the previous process and MCP registrations running", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-plugin-reload-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const packageDirectory = (name) => path.join(directory, name);
  const oldDirectory = packageDirectory("old");
  const brokenDirectory = packageDirectory("broken");
  const manifest = (toolId) => ({
    apiVersion: 1,
    packageContractVersion: 1,
    id: "reload-test",
    name: "Reload Test",
    version: "0.1.0",
    description: "Hot reload rollback test",
    icon: "puzzle",
    main: "index.mjs",
    panels: [],
    mcpGroups: [{ id: "test", name: "Test", description: "Reload contract", toolIds: [toolId] }]
  });
  const packageSource = (registeredToolId, result) => `export function activate(api) {
  api.registerTool({ id: "${registeredToolId}", name: "${registeredToolId}", description: "test", inputSchema: { type: "object", properties: {}, additionalProperties: false } }, async () => "${result}");
}`;
  for (const [root, toolId, value] of [[oldDirectory, "old-tool", "old runtime"], [brokenDirectory, "wrong-tool", "broken runtime"]]) {
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, "package.json"), JSON.stringify({ type: "module", main: "index.mjs" }));
    await writeFile(path.join(root, "index.mjs"), packageSource(toolId, value));
  }

  const runtime = new PluginRuntimeService({
    nodeRuntime: { path: process.execPath, version: process.versions.node, source: "path" },
    hostEntryPath: path.resolve("src/main/services/plugins/PluginHostEntry.ts")
  });
  t.after(() => runtime.dispose());
  await runtime.activate(manifest("old-tool"), oldDirectory);
  await assert.rejects(runtime.activate(manifest("new-tool"), brokenDirectory), /MCP group contract is invalid/);
  assert.equal(runtime.getStatus("reload-test"), "running");
  assert.deepEqual(runtime.listTools().map(({ id }) => id), ["old-tool"]);
  assert.equal(await runtime.invokeTool("reload-test", "old-tool", {}), "old runtime");
});
