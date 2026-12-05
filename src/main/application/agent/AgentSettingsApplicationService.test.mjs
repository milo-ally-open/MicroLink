import assert from "node:assert/strict";
import test from "node:test";
import { AgentSettingsApplicationService } from "./AgentSettingsApplicationService.ts";
import { defaultHarnessConfigurations } from "../../domain/harness/HarnessConfiguration.ts";

const repository = {
  loadAgentSettings: () => ({ initialized: false, settings: null, workspacePath: "" }),
  saveAgentSettings: () => undefined
};

const codexHarness = {
  id: "codex", name: "Codex", description: "", command: "codex-acp", args: [], cwd: "", env: {},
  capabilityProfile: "codex", builtIn: true
};

const codexTemplate = {
  id: "codex", harnessId: "codex", harnessName: "Codex", harnessProfile: "codex", name: "Codex", role: "assistant",
  description: "Default Agent", instructions: "Default instructions", avatar: "", isDefault: false, model: "",
  reasoningEffort: "", capabilities: { mode: "preset", tools: [], mcpServers: [], mcpTools: {}, skills: [], plugins: [] },
  permission: { mode: "workspace-write", codexMode: "ask", readOnlyFolders: [] }
};

function update(overrides = {}) {
  return { id: "codex", harnessId: "codex", name: "Codex", role: "assistant", description: "Default Agent", model: "gpt-test", ...overrides };
}

test("Agent configuration use case normalizes settings and reports runtime invalidations", () => {
  const service = new AgentSettingsApplicationService(repository);
  const input = { updates: [update()], currentAgents: [], harnesses: [codexHarness], templates: [codexTemplate] };
  const first = service.prepareConfiguration(input);

  assert.deepEqual(first.changedAgentIds, ["codex"]);
  assert.equal(first.agents[0].model, "gpt-test");
  assert.deepEqual(first.agents[0].permission, { mode: "workspace-write", codexMode: "ask", readOnlyFolders: [] });

  const unchanged = service.prepareConfiguration({ ...input, currentAgents: first.agents });
  assert.deepEqual(unchanged.changedAgentIds, []);
});

test("Agent configuration use case rejects capabilities outside the selected Harness profile", () => {
  const service = new AgentSettingsApplicationService(repository);
  assert.throws(() => service.prepareConfiguration({
    updates: [update({ capabilities: { mode: "custom", tools: ["not-a-codex-tool"], mcpServers: [], mcpTools: {}, skills: [], plugins: [] } })],
    currentAgents: [], harnesses: [codexHarness], templates: [codexTemplate]
  }), /不支持的选项/);
});

test("Harness configuration use case enforces the fixed supported set and ignores renderer verification", () => {
  const service = new AgentSettingsApplicationService(repository);
  const current = defaultHarnessConfigurations();
  const unchanged = service.prepareHarnessConfiguration({
    harnesses: current.map((harness) => ({ ...harness, verification: { ok: true, checkedAt: 1 } })),
    currentHarnesses: current, agents: [], verificationFor: () => undefined
  });
  assert.deepEqual(unchanged.changedHarnessIds, []);
  assert.equal("verification" in unchanged.harnesses[0], false);

  const edited = service.prepareHarnessConfiguration({
    harnesses: current.map((harness) => harness.id === "deepseek" ? { ...harness, command: "dsh-custom" } : harness),
    currentHarnesses: current, agents: [], verificationFor: () => undefined
  });
  assert.deepEqual(edited.changedHarnessIds, ["deepseek"]);
  assert.throws(() => service.prepareHarnessConfiguration({
    harnesses: current.slice(0, 1), currentHarnesses: current, agents: [], verificationFor: () => undefined
  }), /Both Codex and DeepSeek/);
});
