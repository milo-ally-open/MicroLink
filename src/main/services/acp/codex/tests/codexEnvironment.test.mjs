import assert from "node:assert/strict";
import test from "node:test";
import { applyCodexEnvironment } from "../configuration/codexEnvironment.ts";

function configuredEnvironment(overrides = {}) {
  const environment = { ...overrides };
  applyCodexEnvironment(environment, undefined, { homePath: "C:/codex-home", tempPath: "C:/temp" });
  return { environment, config: JSON.parse(environment.CODEX_CONFIG) };
}

test("enables live MCP tool-list refresh for every Codex ACP session", () => {
  const { config } = configuredEnvironment();
  assert.deepEqual(config.features, { mcp_tool_list_changed: true });
});

test("forces live MCP refresh on while preserving other CODEX_CONFIG values", () => {
  const { config } = configuredEnvironment({ CODEX_CONFIG: JSON.stringify({
    model: "gpt-test",
    features: { apps: true, mcp_tool_list_changed: false },
    experimental_feature: "keep-me"
  }) });

  assert.equal(config.model, "gpt-test");
  assert.deepEqual(config.features, { apps: true, mcp_tool_list_changed: true });
  assert.equal(config.experimental_feature, "keep-me");
});

