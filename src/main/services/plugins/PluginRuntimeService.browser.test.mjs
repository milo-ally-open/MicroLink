import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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
