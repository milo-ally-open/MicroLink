import test from "node:test";
import assert from "node:assert/strict";
import { ConversationApplicationService } from "./ConversationApplicationService.ts";

const agents = [
  { id: "agent-a", name: "Writer", configured: true, setupHint: "" },
  { id: "agent-b", name: "Reviewer", configured: true, setupHint: "" },
  { id: "agent-c", name: "Disabled", configured: false, setupHint: "Configure this Agent first." }
];

test("conversation use case normalizes a turn and shares its selected workspace roster", () => {
  const service = new ConversationApplicationService();
  const turn = service.prepare({
    roomId: "room-a",
    workspaceId: "workspace-a",
    workspaceName: "Research",
    workspaceAgentIds: ["agent-a", "agent-b", "agent-c", "outsider"],
    agentIds: ["agent-a", "agent-b", "agent-a"],
    text: "  Review the draft  ",
    userName: "\n",
    language: "en",
    workspaceFolders: ["C:/workspace"]
  }, agents);

  assert.equal(turn.text, "Review the draft");
  assert.equal(turn.workspaceName, "Research");
  assert.equal(turn.language, "en");
  assert.equal(turn.userName, "Local user");
  assert.deepEqual(turn.agentIds, ["agent-a", "agent-b"]);
  assert.deepEqual(turn.workspaceAgentIds, ["agent-a", "agent-b"]);
  const prompt = service.withWorkspaceRoster("Review the draft", [
    { id: "agent-a", name: "Writer" },
    { id: "agent-b", name: "Reviewer" }
  ], "agent-a", turn.workspaceName, turn.language);
  assert.match(prompt, /Research/);
  assert.match(prompt, /Writer/);
  assert.match(prompt, /Reviewer/);
  assert.match(prompt, /Review the draft/);
});

test("conversation use case rejects unconfigured or cross-workspace Agents", () => {
  const service = new ConversationApplicationService();
  const base = { roomId: "room-a", workspaceId: "workspace-a", text: "Work", workspaceFolders: ["C:/workspace"] };
  assert.throws(() => service.prepare({ ...base, agentIds: ["agent-c"] }, agents), /Configure this Agent first/);
  assert.throws(() => service.prepare({ ...base, workspaceAgentIds: ["agent-a"], agentIds: ["agent-b"] }, agents), /not a member/);
  assert.throws(() => service.prepare({ ...base, agentIds: [] }, agents), /valid chat ID/);
});

test("conversation dispatch owns roster fan-out and flushes collaboration after each turn", async () => {
  const service = new ConversationApplicationService();
  const calls = [];
  let roomContext;
  const runtime = {
    async prepareWorkspace(turn) { calls.push(["workspace", turn.workspaceId]); },
    async ensureSession(turn, agentId, initialMcpGroupIds) {
      calls.push(["session", turn.roomId, agentId, initialMcpGroupIds]);
      return { agentId, status: "online", async configureSkillMcpGroups(groups) { calls.push(["skill-groups", agentId, groups]); }, async prompt(text, userName) { calls.push(["prompt", agentId, text, userName]); } };
    },
    async resolveSkills(_turn, agentId) {
      calls.push(["resolve", agentId]);
      return agentId === "agent-a" ? { instructions: ["## Skill: Review"], mcpGroupIds: ["vibestudio-plan"] } : { instructions: [], mcpGroupIds: [] };
    },
    async flushCollaboration(roomId, agentId) { calls.push(["flush", roomId, agentId]); }
  };
  const collaboration = { setRoomContext(roomId, context) { roomContext = { roomId, ...context }; } };

  const result = await service.dispatch({
    roomId: "room-a", workspaceId: "workspace-a", workspaceName: "Research", workspaceAgentIds: ["agent-a", "agent-b"],
    agentIds: ["agent-a", "agent-b"], text: "Summarize the findings", userName: "Milo", language: "en", workspaceFolders: ["C:/workspace"],
    skillSelections: { "agent-a": [{ id: "a".repeat(64), contentHash: "b".repeat(64) }] }
  }, agents, collaboration, runtime);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(result, { accepted: true });
  assert.equal(roomContext.workspaceId, "workspace-a");
  assert.deepEqual(roomContext.members.map((member) => member.name), ["Writer", "Reviewer"]);
  assert.equal(calls.filter(([kind]) => kind === "prompt").length, 2);
  assert.equal(calls.filter(([kind]) => kind === "flush").length, 2);
  assert.ok(calls.filter(([kind]) => kind === "prompt").every(([, , prompt]) => /Research/.test(prompt) && /Summarize the findings/.test(prompt)));
  assert.match(calls.find(([kind, agentId]) => kind === "prompt" && agentId === "agent-a")[2], /Skill: Review/);
  assert.doesNotMatch(calls.find(([kind, agentId]) => kind === "prompt" && agentId === "agent-b")[2], /Skill: Review/);
  assert.deepEqual(calls.find(([kind, agentId]) => kind === "skill-groups" && agentId === "agent-a")[2], ["vibestudio-plan"]);
  assert.deepEqual(calls.find(([kind, agentId]) => kind === "skill-groups" && agentId === "agent-b")[2], []);
  assert.deepEqual(calls.find(([kind, , agentId]) => kind === "session" && agentId === "agent-a")[3], ["vibestudio-plan"]);
  assert.ok(calls.findIndex(([kind]) => kind === "resolve") < calls.findIndex(([kind]) => kind === "session"));
});

test("conversation dispatch queues guidance for a busy Agent and runs it after the active prompt", async () => {
  const service = new ConversationApplicationService();
  const prompted = [];
  let releaseFirstPrompt;
  let firstPromptStarted;
  const firstStarted = new Promise((resolve) => { firstPromptStarted = resolve; });
  let sessionStatus = "online";
  const session = {
    agentId: "agent-a",
    get status() { return sessionStatus; },
    async configureSkillMcpGroups() {},
    async prompt(text) {
      prompted.push(text);
      if (text.includes("First instruction")) {
        sessionStatus = "busy";
        firstPromptStarted();
        await new Promise((resolve) => { releaseFirstPrompt = resolve; });
        sessionStatus = "online";
      }
    }
  };
  const runtime = {
    async prepareWorkspace() {},
    async resolveSkills() { return { instructions: [], mcpGroupIds: [] }; },
    async ensureSession() { return session; },
    async flushCollaboration() {}
  };
  const collaboration = { setRoomContext() {} };
  const request = (text) => ({ roomId: "room-a", workspaceId: "workspace-a", agentIds: ["agent-a"], text, workspaceFolders: ["C:/workspace"] });

  assert.deepEqual(await service.dispatch(request("First instruction"), agents, collaboration, runtime), { accepted: true });
  await firstStarted;
  assert.deepEqual(await service.dispatch(request("Follow-up guidance"), agents, collaboration, runtime), { accepted: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(prompted.length, 1, "the busy Agent receives no concurrent ACP prompt");
  releaseFirstPrompt();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(prompted.length, 2);
  assert.match(prompted[1], /Follow-up guidance/);
});
