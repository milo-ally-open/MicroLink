import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { discoverAgentSkills, resolveAgentSkillDetails, resolveAgentSkillInstructions } from "../AgentSkillService.ts";

test("Skill discovery keeps Harness and source identity separate and injects only selected local instructions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-agent-skills-"));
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
    const localSkills = catalog.filter((entry) => entry.name === "Shared label");
    assert.equal(localSkills.length, 2);
    assert.notEqual(localSkills[0].id, localSkills[1].id);
    assert.deepEqual(new Set(localSkills.map((entry) => entry.agentId)), new Set(["codex-agent", "dsh-agent"]));
    const codex = localSkills.find((entry) => entry.agentId === "codex-agent");
    const dsh = localSkills.find((entry) => entry.agentId === "dsh-agent");
    const injected = await resolveAgentSkillInstructions({ agent: agents[0], harness: harnesses[0], userDataPath: root, workspaceFolders: [project], selections: [{ id: codex.id, contentHash: codex.contentHash }], language: "en" });
    assert.match(injected[0], /Codex instructions/);
    assert.doesNotMatch(injected[0], /DSH instructions/);
    await assert.rejects(resolveAgentSkillInstructions({ agent: agents[0], harness: harnesses[0], userDataPath: root, workspaceFolders: [project], selections: [{ id: dsh.id, contentHash: dsh.contentHash }], language: "en" }), /missing or has changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Skill resolution fails when selected content changes after catalog refresh", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-agent-skills-stale-"));
  const project = path.join(root, "project");
  const skillDir = path.join(project, ".agents", "skills", "edit");
  const agent = { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true };
  const harness = { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: path.join(root, "codex-home") } };
  try {
    await mkdir(skillDir, { recursive: true });
    const file = path.join(skillDir, "SKILL.md");
    await writeFile(file, "---\nname: Edit\n---\nOld instructions.");
    const entry = (await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [project] })).find(({ name }) => name === "Edit");
    await writeFile(file, "---\nname: Edit\n---\nChanged instructions.");
    await assert.rejects(resolveAgentSkillInstructions({ agent, harness, userDataPath: root, workspaceFolders: [project], selections: [{ id: entry.id, contentHash: entry.contentHash }], language: "en" }), /missing or has changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("shared VibeStudio Skills are found by Codex and DSH with their MCP groups", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-shared-skills-"));
  const project = path.join(root, "project");
  const sharedSkill = path.join(project, ".vibestudio", "skills", "plan");
  const agents = [
    { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true },
    { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true }
  ];
  const harnesses = [
    { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: path.join(root, "codex-home") } },
    { id: "dsh-harness", capabilityProfile: "deepseek", env: { DSH_HOME: path.join(root, "dsh-home") } }
  ];
  try {
    await mkdir(sharedSkill, { recursive: true });
    await writeFile(path.join(sharedSkill, "SKILL.md"), "---\nname: Vibe Studio Plan\ndescription: Plan with shared MCP tools\nvibe-studio-mcp-group: vibe-studio-plan\n---\nPlan instructions.");
    const catalog = await discoverAgentSkills({ agents, harnesses, userDataPath: root, workspaceFolders: [project] });
    assert.equal(catalog.filter(({ name }) => name === "Vibe Studio Plan").length, 2);
    for (const agent of agents) {
      const skill = catalog.find((candidate) => candidate.agentId === agent.id && candidate.name === "Vibe Studio Plan");
      assert.equal(skill.source, "provider", "bundled VibeStudio skill takes precedence over the same project root");
      const harness = harnesses.find(({ id }) => id === agent.harnessId);
      const resolved = await resolveAgentSkillDetails({ agent, harness, userDataPath: root, workspaceFolders: [project], selections: [{ id: skill.id, contentHash: skill.contentHash }], language: "en" });
      assert.deepEqual(resolved.mcpGroupIds, ["vibe-studio-plan"]);
      assert.match(resolved.instructions[0], /Use the Vibe Studio Plan MCP group/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("user-level VibeStudio plugin Skills appear for Codex and DSH and keep MCP tools visible", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-global-plugin-skills-"));
  const plugin = path.join(root, "plugins", "research-helper");
  const skillDir = path.join(plugin, "skills", "research");
  const agents = [
    { id: "codex-agent", harnessId: "codex-harness", harnessProfile: "codex", configured: true },
    { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true }
  ];
  const harnesses = [
    { id: "codex-harness", capabilityProfile: "codex", env: { CODEX_HOME: path.join(root, "codex-home") } },
    { id: "dsh-harness", capabilityProfile: "deepseek", env: { DSH_HOME: path.join(root, "dsh-home") } }
  ];
  try {
    await mkdir(skillDir, { recursive: true });
    await writeFile(path.join(plugin, "package.json"), JSON.stringify({
      name: "@vibestudio/research-helper",
      version: "1.0.0",
      type: "module",
      main: "index.mjs",
      vibestudio: {
        apiVersion: 1,
        id: "research-helper",
        name: "Research Helper",
        description: "Shared research workflow",
        icon: "sparkles",
        panels: [],
        mcpGroups: [{ id: "vibe-studio-plan", name: "Planning", description: "Plan work", toolIds: ["create-plan"] }]
      }
    }));
    await writeFile(path.join(plugin, "index.mjs"), "export function activate() {}\n");
    await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: Source Research\ndescription: Verify evidence\nvibe-studio-mcp-group: vibe-studio-plan\n---\nPlugin instructions at {{vibestudio_plugin_directory}}.");
    const catalog = await discoverAgentSkills({ agents, harnesses, userDataPath: root, workspaceFolders: [] });
    const pluginSkills = catalog.filter(({ name }) => name === "Source Research");
    assert.equal(pluginSkills.length, 2);
    assert.deepEqual(new Set(pluginSkills.map(({ source }) => source)), new Set(["vibestudio-plugin"]));
    for (const agent of agents) {
      const harness = harnesses.find(({ id }) => id === agent.harnessId);
      const selected = pluginSkills.find(({ agentId }) => agentId === agent.id);
      const details = await resolveAgentSkillDetails({ agent, harness, userDataPath: root, workspaceFolders: [], selections: [{ id: selected.id, contentHash: selected.contentHash }], language: "en" });
      assert.deepEqual(details.mcpGroupIds, ["vibe-studio-plan"]);
      assert.ok(details.instructions[0].includes(path.join(root, "plugins")));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Codex exposes enabled plugin Skills with plugin identity and injects their instructions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-codex-plugin-skill-"));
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

    const skill = (await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] })).find(({ name }) => name === "Presentation design");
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
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-codex-plugin-policy-"));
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
    assert.equal(catalog.some(({ name }) => name === "Should not appear"), false);

    await writeFile(path.join(home, "config.toml"), '[plugins."disabled@market"]\nenabled = true\n');
    const afterEnable = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.equal(afterEnable.some(({ name }) => name === "Should not appear"), false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("DSH discovers skills from DSH_AGENTS_HOME and a configured bundled root", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-dsh-skill-roots-"));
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
    assert.deepEqual(new Set(catalog.map((entry) => entry.name)), new Set(["DSH User Skill", "DSH Bundled Skill", "Vibe Studio Plan", "Vibe Studio Execute", "Vibe Studio Remote", "Vibe Studio Plugin"]));
    assert.equal(catalog.find((entry) => entry.name === "DSH Bundled Skill").source, "provider");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("DSH custom Skill roots follow the selected profile and argv patch configuration", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-dsh-custom-skill-roots-"));
  const dshHome = path.join(root, "dsh-home");
  const profileDir = path.join(dshHome, "profiles", "acp");
  const profileRoot = path.join(root, "profile-skills");
  const overlayRoot = path.join(root, "overlay-skills");
  const workspaceSkill = path.join(root, "project", ".dsh", "skills", "workspace-skill");
  const agent = { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true };
  const harness = { id: "dsh-harness", capabilityProfile: "deepseek", args: ["--profile", "acp", "--patch", path.join(root, "agent.patch.yml")], cwd: root, env: { DSH_HOME: dshHome } };
  try {
    await mkdir(profileDir, { recursive: true });
    for (const skill of [profileRoot, overlayRoot, workspaceSkill]) await mkdir(skill, { recursive: true });
    await writeFile(path.join(profileDir, "cordis.patch.yml"), [
      "- id: skill-filesystem",
      "  config:",
      "    customSkillDirs:",
      `      - ${JSON.stringify(profileRoot)}`
    ].join("\n"));
    await writeFile(path.join(root, "agent.patch.yml"), [
      "- id: skill-filesystem",
      "  config:",
      "    includeDefaultRoots: false",
      "    customSkillDirs:",
      `      - ${JSON.stringify(overlayRoot)}`
    ].join("\n"));
    await writeFile(path.join(profileRoot, "SKILL.md"), "---\nname: Profile Skill\n---\nProfile.");
    await writeFile(path.join(overlayRoot, "SKILL.md"), "---\nname: Overlay Skill\n---\nOverlay.");
    await writeFile(path.join(workspaceSkill, "SKILL.md"), "---\nname: Workspace Skill\n---\nWorkspace.");
    const catalog = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [path.join(root, "project")] });
    assert.deepEqual(new Set(catalog.map((entry) => entry.name)), new Set(["Overlay Skill", "Vibe Studio Plan", "Vibe Studio Execute", "Vibe Studio Remote", "Vibe Studio Plugin"]));
    const overlay = catalog.find((entry) => entry.name === "Overlay Skill");
    assert.equal(overlay.source, "provider");
    assert.equal(overlay.sourceName, "DeepSeek Harness custom Skill directory");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("DSH partial provider overlays preserve configured roots while honoring isolated bundled roots", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-dsh-partial-skill-overlay-"));
  const dshHome = path.join(root, "dsh-home");
  const profileDir = path.join(dshHome, "profiles", "acp");
  const profileRoot = path.join(root, "profile-skills");
  const overlayBundledRoot = path.join(root, "overlay-bundled-skills");
  const agent = { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true };
  const harness = { id: "dsh-harness", capabilityProfile: "deepseek", args: ["--profile", "acp", "--patch", path.join(root, "agent.patch.yml")], cwd: root, env: { DSH_HOME: dshHome, DSH_BUNDLED_SKILL_DIR: path.join(root, "default-bundled") } };
  try {
    await mkdir(profileDir, { recursive: true });
    for (const skill of [profileRoot, overlayBundledRoot]) await mkdir(skill, { recursive: true });
    await writeFile(path.join(profileDir, "cordis.patch.yml"), [
      "- id: skill-filesystem",
      "  config:",
      "    customSkillDirs:",
      `      - ${JSON.stringify(profileRoot)}`
    ].join("\n"));
    await writeFile(path.join(root, "agent.patch.yml"), [
      "- id: skill-filesystem",
      "  config:",
      "    includeDefaultRoots: false",
      `    bundledSkillDir: ${JSON.stringify(overlayBundledRoot)}`
    ].join("\n"));
    await writeFile(path.join(profileRoot, "SKILL.md"), "---\nname: Profile Skill\n---\nProfile.");
    await writeFile(path.join(overlayBundledRoot, "SKILL.md"), "---\nname: Isolated Bundled Skill\n---\nBundled.");
    const catalog = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [] });
    assert.deepEqual(new Set(catalog.map((entry) => entry.name)), new Set(["Profile Skill", "Isolated Bundled Skill", "Vibe Studio Plan", "Vibe Studio Execute", "Vibe Studio Remote", "Vibe Studio Plugin"]));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("DSH does not offer filesystem Skills when the active provider is disabled", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "vibestudio-dsh-disabled-skill-provider-"));
  const dshHome = path.join(root, "dsh-home");
  const project = path.join(root, "project");
  const agent = { id: "dsh-agent", harnessId: "dsh-harness", harnessProfile: "deepseek", configured: true };
  const harness = { id: "dsh-harness", capabilityProfile: "deepseek", cwd: project, env: { DSH_HOME: dshHome } };
  try {
    await mkdir(path.join(dshHome, "profiles", "acp"), { recursive: true });
    await mkdir(path.join(project, ".dsh", "skills", "project-skill"), { recursive: true });
    await writeFile(path.join(dshHome, "profiles", "acp", "cordis.patch.yml"), "- id: skill-filesystem\n  disabled: true\n");
    await writeFile(path.join(project, ".dsh", "skills", "project-skill", "SKILL.md"), "---\nname: Disabled Provider Skill\n---\nHidden.");
    const catalog = await discoverAgentSkills({ agents: [agent], harnesses: [harness], userDataPath: root, workspaceFolders: [project] });
    assert.deepEqual(new Set(catalog.map(({ name }) => name)), new Set(["Vibe Studio Plan", "Vibe Studio Execute", "Vibe Studio Remote", "Vibe Studio Plugin"]));
  } finally { await rm(root, { recursive: true, force: true }); }
});
