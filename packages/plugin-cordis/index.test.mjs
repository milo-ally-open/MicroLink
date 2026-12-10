import assert from "node:assert/strict";
import test from "node:test";
import { Context } from "cordis";
import { defineCordisPlugin } from "./index.js";

test("Cordis adapter exposes the Vibe Studio API and disposes its context through the host lifecycle", async () => {
  let hostDisposer;
  let disposed = false;
  const api = {
    pluginId: "cordis-sample",
    log() {},
    registerAction() {},
    registerTool() {},
    openBrowser: async () => ({}),
    effect(disposer) { hostDisposer = disposer; }
  };
  const activate = defineCordisPlugin((ctx) => {
    assert.equal(ctx.vibeStudio, api);
    ctx.effect(() => () => { disposed = true; });
    return () => { disposed = true; };
  });

  const ctx = await activate(api);
  assert.ok(ctx instanceof Context);
  assert.equal(typeof hostDisposer, "function");
  assert.equal(disposed, false);
  await hostDisposer();
  assert.equal(disposed, true);
});

test("Cordis adapter rejects invalid activation inputs", () => {
  assert.throws(() => defineCordisPlugin(null), /Cordis plugin function/);
  const activate = defineCordisPlugin(() => {});
  assert.rejects(() => activate({}), /Vibe Studio plugin API/);
});
