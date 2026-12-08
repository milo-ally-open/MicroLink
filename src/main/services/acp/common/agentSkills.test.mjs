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
