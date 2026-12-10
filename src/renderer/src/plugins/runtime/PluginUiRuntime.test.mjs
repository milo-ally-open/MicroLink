import assert from "node:assert/strict";
import test from "node:test";
import { PluginUiRuntime } from "./PluginUiRuntime.ts";

function plugin({ enabled = true, status = "running", rendererRevision = 1 } = {}) {
  return {
    id: "mini-browser", name: "Mini Browser", version: "1.0.0", description: "", icon: "globe", main: "index.mjs",
    panels: [{ id: "browser", title: "Browser", description: "", icon: "globe" }], enabled, status,
    renderer: { entry: "renderer/index.js" }, rendererRevision
  };
}

test("Renderer modules register panels and shell contributions and dispose on hot reload", async () => {
  const calls = [];
  let disposeCount = 0;
  const runtime = new PluginUiRuntime(async (url) => {
    calls.push(url);
    return { activate(api) {
      api.registerPanel("browser", () => {});
      api.registerContribution("composer.actions", "open", () => {});
      return () => { disposeCount += 1; };
    } };
  });
  await runtime.sync({ revision: 1, plugins: [plugin()] });
  assert.equal(typeof runtime.getPanel("mini-browser", "browser"), "function");
  assert.equal(runtime.getContributions("composer.actions", [plugin()]).length, 1);
  await runtime.sync({ revision: 2, plugins: [plugin({ rendererRevision: 2 })] });
  assert.equal(disposeCount, 1);
  assert.equal(calls.length, 2);
  await runtime.sync({ revision: 3, plugins: [plugin({ enabled: false, rendererRevision: 2 })] });
  assert.equal(runtime.getPanel("mini-browser", "browser"), undefined);
  assert.equal(runtime.getContributions("composer.actions", [plugin({ enabled: false, rendererRevision: 2 })]).length, 0);
  assert.equal(disposeCount, 2);
});

test("Renderer registration rejects undeclared panels and unsupported shell slots", async () => {
  const runtime = new PluginUiRuntime(async () => ({ activate(api) {
    assert.throws(() => api.registerPanel("missing", () => {}), /Unknown panel/);
    assert.throws(() => api.registerContribution("unknown", "control", () => {}), /Unsupported UI slot/);
  } }));
  await runtime.sync({ revision: 1, plugins: [plugin()] });
  assert.equal(runtime.getError("mini-browser"), undefined);
});

test("failed Renderer hot reload keeps the previous registered UI", async () => {
  let fail = false;
  const runtime = new PluginUiRuntime(async () => {
    if (fail) throw new Error("syntax error");
    return { activate(api) { api.registerPanel("browser", () => {}); return () => {}; } };
  });
  await runtime.sync({ revision: 1, plugins: [plugin()] });
  const original = runtime.getPanel("mini-browser", "browser");
  fail = true;
  await runtime.sync({ revision: 2, plugins: [plugin({ rendererRevision: 2 })] });
  assert.equal(runtime.getPanel("mini-browser", "browser"), original);
  assert.match(runtime.getError("mini-browser"), /previous UI is still active/);
});

test("Renderer browser helper accepts only HTTP(S) URLs", () => {
  const runtime = new PluginUiRuntime();
  globalThis.window = { vibestudio: {} };
  globalThis.document = { createElement: () => ({ setAttribute() {}, style: {}, }), };
  assert.throws(() => runtime.createHostApi("mini-browser").createBrowserView({ append() {} }, "file:///etc/passwd"), /HTTP or HTTPS/);
  delete globalThis.window;
  delete globalThis.document;
});
