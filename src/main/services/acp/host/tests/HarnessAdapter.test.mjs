import assert from "node:assert/strict";
import test from "node:test";
import { HarnessAdapterRegistry } from "../HarnessAdapterRegistry.ts";

test("Harness adapter registry delegates installation discovery and launch to the owning adapter", async () => {
  const calls = [];
  const makeAdapter = (id) => ({
    manifest: { id, name: id, version: "1.0.0", description: "test", capabilities: ["installation"] },
    async discover(harness) { calls.push(["discover", id, harness.id]); return { id, state: "ready", accountHomePath: "", accountHomeSource: "user-profile", signedIn: false }; },
    resolveAutomaticLaunch(_harness, installation) { calls.push(["launch", id, installation.id]); return { command: id, args: [], executablePath: id }; }
  });
  const registry = new HarnessAdapterRegistry([makeAdapter("codex"), makeAdapter("deepseek")]);
  assert.deepEqual(registry.harnessIds(), ["codex", "deepseek"]);

  const harness = { id: "deepseek", name: "DSH" };
  const installation = await registry.discover(harness);
  assert.equal(installation.id, "deepseek");
  assert.equal(registry.resolveAutomaticLaunch(harness, installation)?.command, "deepseek");
  assert.deepEqual(calls, [["discover", "deepseek", "deepseek"], ["launch", "deepseek", "deepseek"]]);
});

test("Harness adapter registry reports unknown providers without throwing", async () => {
  const registry = new HarnessAdapterRegistry([]);
  const result = await registry.discover({ id: "future", name: "Future" });
  assert.equal(result.state, "unsupported");
  assert.equal(registry.resolveAutomaticLaunch({ id: "future" }, result), null);
});
