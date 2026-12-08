import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverAgentSkills, resolveAgentSkillInstructions } from "./agentSkills.ts";

test("Skill discovery keeps Harness and source identity separate and injects only selected local instructions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "microlink-agent-skills-"));
  const codexHome = path.join(root, "codex-home");
  const dshHome = path.join(root, "dsh-home");
  const project = path.join(root, "project");
  const codexSkillDir = path.join(project, ".codex", "skills", "reviewer");
  const dshSkillDir = path.join(project, ".dsh", "skills", "reviewer");
  const agents = [
    { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true },
    { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true }
  ];
  const harnesses = [
    { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: codexHome } },
    { id: "dsh-harness", capabilityProfile: "deepseek", env: { DSH_HOME: dshHome } }
  ];
  try {
    await mkdir(codexSkillDir, { recursive: true });
    await mkdir(dshSkillDir, { recursive: true });
    await writeFile(path.join(codexSkillDir, "SKILL.md"), "---\nname: Shared label\ndescription: Codex-specific skill\n---\nCodex instructions.");
    await writeFile(path.join(dshSkillDir, "SKILL.md"), "---\nname: Shared label\ndescription: DSH-specific skill\n---\nDSH instructions.");
    const catalog = await discoverAgentSkills({ agents, harnesses, userDataPath: root, workspaceFolders: [project] });
    assert.equal(catalog.length, 2);
    assert.notEqual(catalog[0].id, catalog[1].id);
    assert.deepEqual(new Set(catalog.map((entry) => entry.agentId)), new Set(["codex-agent", "dsh-agent"]));
    const codex = catalog.find((entry) => entry.agentId === "codex-agent");
    const dsh = catalog.find((entry) => entry.agentId === "dsh-agent");
    const injected = await resolveAgentSkillInstructions({ agent: agents[0], harness: harnesses[0], userDataPath: root, workspaceFolders: [project], selections: [{ id: codex.id, contentHash: codex.contentHash }], language: "en" });
    assert.match(injected[0], /Codex instructions/);
    assert.doesNotMatch(injected[0], /DSH instructions/);
    await assert.rejects(resolveAgentSkillInstructions({ agent: agents[0], harness: harnesses[0], userDataPath: root, workspaceFolders: [project], selections: [{ id: dsh.id, contentHash: dsh.contentHash }], language: "en" }), /missing or has changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Skill resolution fails when selected content changes after catalog refresh", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "microlink-agent-skills-stale-"));
  const project = path.join(root, "project");
  const skillDir = path.join(project, ".agents", "skills", "edit");
  const agent = { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true };
  const harness = { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: path.join(root, "codex-home") } };
  try {
    await mkdir(skillDir, { recursive: true });
    const file = path.join(skillDir, "SKILL.md");
    await writeFile(file, "---\nname: Edit\n---\nOld instructions.");
    const [entry] = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [project] });
    await writeFile(file, "---\nname: Edit\n---\nChanged instructions.");
    await assert.rejects(resolveAgentSkillInstructions({ agent, harness, userDataPath: root, workspaceFolders: [project], selections: [{ id: entry.id, contentHash: entry.contentHash }], language: "en" }), /missing or has changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Codex exposes enabled plugin Skills with plugin identity and injects their instructions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "microlink-codex-plugin-skill-"));
  const home = path.join(root, "codex-home");
  const pluginRoot = path.join(home, "plugins", "cache", "openai-primary-runtime", "presentations", "26.1130.10127");
  const skillDir = path.join(pluginRoot, "skills", "presentations");
  const agent = { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true };
  const harness = { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: home } };
  try {
    await mkdir(path.join(pluginRoot, ".codex-plugin"), { recursive: true });
    await mkdir(skillDir, { recursive: true });
    await writeFile(path.join(home, "config.toml"), '[plugins."presentations@openai-primary-runtime"]\nenabled = true\n');
    await writeFile(path.join(pluginRoot, ".codex-plugin", "plugin.json"), JSON.stringify({
      name: "presentations", version: "26.1130.10127", interface: { displayName: "Presentations" }, skills: "./skills/"
    }));
    await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: Presentation design\ndescription: Create and edit presentations\n---\nUse the presentation workflow.");

    const [skill] = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.equal(skill.name, "Presentation design");
    assert.equal(skill.source, "plugin");
    assert.equal(skill.sourceName, "Presentations");
    assert.equal(skill.sourceId, "plugin:presentations@openai-primary-runtime:26.1130.10127");
    assert.equal(skill.sourceVersion, "26.1130.10127");
    const [instructions] = await resolveAgentSkillInstructions({ agent, harness, userDataPath: root, workspaceFolders: [], selections: [{ id: skill.id, contentHash: skill.contentHash }], language: "en" });
    assert.match(instructions, /Use the presentation workflow/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Codex plugin Skills require an enabled plugin and manifest paths cannot escape the plugin directory", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "microlink-codex-plugin-policy-"));
  const home = path.join(root, "codex-home");
  const pluginRoot = path.join(home, "plugins", "cache", "market", "disabled");
  const escapedSkill = path.join(root, "outside-skill");
  const agent = { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true };
  const harness = { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: home } };
  try {
    await mkdir(path.join(pluginRoot, "1.0.0", ".codex-plugin"), { recursive: true });
    await mkdir(escapedSkill, { recursive: true });
    await writeFile(path.join(home, "config.toml"), '[plugins."disabled@market"]\nenabled = false\n');
    await writeFile(path.join(pluginRoot, "1.0.0", ".codex-plugin", "plugin.json"), JSON.stringify({ name: "disabled", skills: "../../../../../../outside-skill" }));
    await writeFile(path.join(escapedSkill, "SKILL.md"), "---\nname: Should not appear\n---\nNo.");
    const catalog = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.deepEqual(catalog, []);

    await writeFile(path.join(home, "config.toml"), '[plugins."disabled@market"]\nenabled = true\n');
    const afterEnable = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.deepEqual(afterEnable, []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("DSH discovers skills from DSH_AGENTS_HOME and a configured bundled root", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "microlink-dsh-skill-roots-"));
  const dshHome = path.join(root, "dsh-home");
  const agentsHome = path.join(root, "agents-home");
  const bundled = path.join(root, "bundled");
  const agent = { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true };
  const harness = { id: "dsh-harness", capabilityProfile: "deepseek", env: { DSH_HOME: dshHome, DSH_AGENTS_HOME: agentsHome, DSH_BUNDLED_SKILL_DIR: bundled } };
  try {
    const userSkill = path.join(agentsHome, "skills", "user-skill");
    const bundledSkill = path.join(bundled, "bundled-skill");
    await mkdir(userSkill, { recursive: true });
    await mkdir(bundledSkill, { recursive: true });
    await writeFile(path.join(userSkill, "SKILL.md"), "---\nname: DSH User Skill\n---\nUser instructions.");
    await writeFile(path.join(bundledSkill, "SKILL.md"), "---\nname: DSH Bundled Skill\n---\nBundled instructions.");
    const catalog = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.deepEqual(new Set(catalog.map((entry) => entry.name)), new Set(["DSH User Skill", "DSH Bundled Skill"]));
    assert.equal(catalog.find((entry) => entry.name === "DSH Bundled Skill").source, "provider");
  } finally { await rm(root, { recursive: true, force: true }); }
});
