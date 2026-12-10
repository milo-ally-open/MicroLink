import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CoreService } from "./CoreService.ts";
import { PermissionApplicationService } from "./application/permissions/PermissionApplicationService.ts";
import { UserQuestionApplicationService } from "./application/communication/UserQuestionApplicationService.ts";
import { ConversationApplicationService } from "./application/communication/ConversationApplicationService.ts";
import { AgentCollaborationApplicationService } from "./application/communication/AgentCollaborationApplicationService.ts";
import { AcpConversationSessionService } from "../main/services/acp/host/AcpConversationSessionService.ts";
import { WorkspaceService } from "../main/services/workspace/WorkspaceService.ts";

const mcpTools = { invoke: async () => ({}) };

test("Core snapshot includes current runtime, persisted data, and unresolved user decisions", () => {
  const status = { workspace: "C:/repo", agents: [] };
  const applicationData = { workspaces: [{ id: "w1" }], conversations: [], userProfile: { name: "Milo", avatar: "" }, language: "en" };
  const permission = { type: "permission_request", approvalId: "approval-1", roomId: "room-1", agentId: "agent-1", title: "Write file", description: "repo/a.ts", source: "client-fs", scope: "once", options: [] };
  const question = { type: "question_request", questionId: "question-1", roomId: "room-1", agentId: "agent-1", question: "Continue?", options: [], allowCustom: true };
  const core = new CoreService(
    { sessions: { getStatus: () => status }, harnessAdministration: {}, attachments: {}, communication: {} },
    { load: () => applicationData },
    { getPendingQuestions: () => [question] },
    { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions: { getPendingRequests: () => [permission] }, mcpTools }
  );

  assert.deepEqual(core.getSnapshot(), {
    schemaVersion: 1,
    sequence: 0,
    runtime: status,
    applicationData,
    pendingPermissions: [permission],
    pendingQuestions: [question]
  });
});

test("Core owns pending permission snapshots and routes decisions through its application port", async () => {
  const published = [];
  const permissions = new PermissionApplicationService((event) => published.push(event));
  const core = new CoreService(
    {
      sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {}
    },
    { load: () => null },
    { getPendingQuestions: () => [] },
    { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions, mcpTools }
  );

  const result = permissions.request({
    roomId: "room-1", agentId: "agent-1", source: "remote-command", scope: "once",
    title: "Approve remote command", description: "Run pwd", options: [{ optionId: "allow_once", name: "Run", kind: "allow_once" }]
  });
  const request = published[0];
  assert.equal(core.getSnapshot().pendingPermissions[0].approvalId, request.approvalId);
  core.answerPermission(request.approvalId, "allow_once");
  assert.equal(await result, "allow_once");
  assert.equal(core.getSnapshot().pendingPermissions.length, 0);
  assert.equal(published[1].type, "permission_result");
});

test("permission timeout clears the Core snapshot and publishes one terminal result", async () => {
  const published = [];
  const permissions = new PermissionApplicationService((event) => published.push(event), 5);
  const result = permissions.request({
    roomId: "room-timeout", agentId: "agent-1", source: "remote-command", scope: "once",
    title: "Approve command", description: "Run pwd", options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }]
  });
  const approval = published[0];
  assert.equal(permissions.getPendingRequests().length, 1);
  assert.equal(await result, "cancelled");
  assert.deepEqual(permissions.getPendingRequests(), []);
  assert.equal(published.filter((event) => event.type === "permission_result" && event.approvalId === approval.approvalId && event.decision === "timed_out").length, 1);
  assert.throws(() => permissions.answer(approval.approvalId, "allow"), /已失效/);
});

test("Core shutdown cancels outstanding permission and user-question decisions", async () => {
  const emitted = [];
  const permissions = new PermissionApplicationService((event) => emitted.push(event));
  const questions = new UserQuestionApplicationService((event) => emitted.push(event));
  const core = new CoreService(
    { sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} }, { load: () => null }, questions,
    { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions, mcpTools }
  );
  const approval = permissions.request({
    roomId: "room-1", agentId: "agent-1", source: "remote-command", scope: "once",
    title: "Approve remote command", description: "Run pwd", options: [{ optionId: "allow_once", name: "Run", kind: "allow_once" }]
  });
  const question = questions.ask({ roomId: "room-1", agentId: "agent-1", question: "Continue?", options: [], allowCustom: true });
  const questionId = emitted.find((event) => event.type === "question_request").questionId;

  core.dispose();
  assert.equal(await approval, "cancelled");
  assert.equal(await question, null);
  assert.deepEqual(core.getSnapshot().pendingPermissions, []);
  assert.deepEqual(core.getSnapshot().pendingQuestions, []);
  assert.equal(emitted.some((event) => event.type === "permission_result" && event.decision === "cancelled"), true);
  assert.equal(emitted.some((event) => event.type === "question_result" && event.questionId === questionId && event.outcome === "shutdown"), true);
});

test("user question decisions publish terminal events for answer, cancel, and timeout", async () => {
  const emitted = [];
  const questions = new UserQuestionApplicationService((event) => emitted.push(event), 5);
  const answered = questions.ask({ roomId: "room-1", agentId: "agent-1", question: "A?", options: [], allowCustom: true });
  const answerRequest = emitted[0];
  questions.answer(answerRequest.questionId, "accept", "yes");
  assert.equal(await answered, "yes");
  assert.equal(emitted.at(-1).outcome, "answered");

  const cancelled = questions.ask({ roomId: "room-1", agentId: "agent-1", question: "B?", options: [], allowCustom: true });
  const cancelRequest = emitted.at(-1);
  questions.answer(cancelRequest.questionId, "cancel");
  assert.equal(await cancelled, null);
  assert.equal(emitted.at(-1).outcome, "cancelled");

  const timedOut = questions.ask({ roomId: "room-1", agentId: "agent-1", question: "C?", options: [], allowCustom: true });
  assert.equal(await timedOut, null);
  assert.equal(emitted.at(-1).outcome, "timed_out");
});

test("Core events are sequenced live without retaining a replay log", () => {
  const core = new CoreService({ sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} }, { load: () => null }, { getPendingQuestions: () => [] }, { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions: { getPendingRequests: () => [] }, mcpTools });
  const received = [];
  const stop = core.subscribe((event) => received.push(event));
  core.publish({ type: "turn_complete", roomId: "room-1", agentId: "agent-1" });
  stop();
  core.publish({ type: "turn_complete", roomId: "room-2", agentId: "agent-1" });
  assert.deepEqual(received, [{ sequence: 1, event: { type: "turn_complete", roomId: "room-1", agentId: "agent-1" } }]);
  assert.equal(core.getSnapshot().sequence, 2);
});

test("Core publishes persisted state commands to connected clients", () => {
  let state = { workspaces: [], conversations: [], userProfile: { name: "Milo", avatar: "" }, language: "en" };
  const repository = {
    load() { return state; },
    execute(command) {
      if (command.type === "set-language") state = { ...state, language: command.language };
      return state;
    }
  };
  const core = new CoreService({ sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} }, repository, { getPendingQuestions: () => [] }, { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions: { getPendingRequests: () => [] }, mcpTools });
  const received = [];
  core.subscribe((event) => received.push(event));
  core.updateApplicationData({ type: "set-language", language: "ja" });
  assert.deepEqual(received, [{ sequence: 1, event: { type: "application_data_changed", command: { type: "set-language", language: "ja" } } }]);
});

test("Core routes sessions, Harness administration, attachments, and communication through separate ports", async () => {
  const calls = [];
  const runtimePorts = {
    sessions: { getStatus: () => ({ status: "online" }), prompt: (...args) => { calls.push(["session", ...args]); return Promise.resolve({ accepted: true }); } },
    harnessAdministration: { configureHarnesses: (...args) => { calls.push(["harness", ...args]); return Promise.resolve([]); } },
    attachments: { writeAttachmentUploadChunk: (...args) => calls.push(["attachment", ...args]) },
    communication: { startCommunication: () => { calls.push(["communication"]); return Promise.resolve({ enabled: true }); } }
  };
  const core = new CoreService(
    runtimePorts, { load: () => null }, { getPendingQuestions: () => [], dispose: () => {} },
    { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions: { getPendingRequests: () => [], cancelAll: () => {} }, mcpTools }
  );

  await core.prompt({ roomId: "room-1", agentIds: ["agent-1"], text: "hello" });
  await core.configureHarnesses([]);
  core.writeAttachmentUploadChunk("upload-1", 0, new Uint8Array([1]));
  await core.startCommunication();

  assert.deepEqual(calls, [
    ["session", { roomId: "room-1", agentIds: ["agent-1"], text: "hello" }],
    ["harness", []],
    ["attachment", "upload-1", 0, new Uint8Array([1])],
    ["communication"]
  ]);
  assert.deepEqual(core.getStatus(), { status: "online" });
});

test("Core prompt crosses the conversation service and ACP session adapter for both Harness profiles", async (t) => {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), "vibestudio-core-prompt-"));
  await mkdir(path.join(userDataPath, "plugins"));
  t.after(() => rm(userDataPath, { recursive: true, force: true }));
  for (const harnessId of ["codex", "deepseek"]) {
    const events = [];
    const agent = {
      id: `agent-${harnessId}`, harnessId, harnessName: harnessId, harnessProfile: harnessId, name: harnessId,
      role: "assistant", description: "", instructions: "", isDefault: true, model: "default", configured: true,
      permission: { mode: "workspace-write", readOnlyFolders: [] }, setupHint: ""
    };
    const connections = [];
    let sessions;
    const collaboration = new AgentCollaborationApplicationService({
      getAgentStatus: (roomId, agentId) => sessions?.getAgentStatus(roomId, agentId) ?? "offline",
      deliverMessage: async () => false
    });
    const permissions = new PermissionApplicationService((event) => events.push(event));
    sessions = new AcpConversationSessionService({
      baseWorkspace: new WorkspaceService([]),
      workspaceFolders: {
        getWorkspaceFolders: () => [],
        getWorkspaceFolderAssociations: () => [{ id: "remote-root", kind: "remote", connectionId: "ssh-1", path: "/srv/work" }],
        getWorkspaceRoots: () => []
      },
      permissions,
      conversations: new ConversationApplicationService(),
      collaboration,
      emit: (event) => events.push(event),
      userDataPath,
      getStatus: () => ({ agents: [agent], live: {}, workspace: "/", protocol: "ACP", nodeVersion: null, harnesses: [], agentTemplates: [], communicationMcp: { enabled: false } }),
      getAgents: () => [agent],
      createConnection: (selectedAgent, roomId, context) => {
        const connection = {
          agentId: selectedAgent.id, roomId, language: context.language, status: "offline", cancelled: false, disposed: false,
          async start() { this.status = "online"; },
          async configureSkillMcpGroups() {},
          async prompt(text, userName) {
            this.status = "busy";
            this.promptText = text;
            this.userName = userName;
            events.push({ type: "session_update", roomId, agentId: selectedAgent.id, sessionId: `session-${harnessId}`, update: { kind: "message", messageId: "message-1", mode: "append", content: `reply:${harnessId}` } });
            return new Promise((resolve) => { this.finish = () => { this.status = "online"; resolve(); }; });
          },
          cancel() { this.cancelled = true; this.finish?.(); },
          dispose() { this.disposed = true; this.status = "offline"; }
        };
        connections.push(connection);
        return connection;
      }
    });
    const core = new CoreService(
      { sessions, harnessAdministration: {}, attachments: {}, communication: {} },
      { load: () => null },
      { getPendingQuestions: () => [], dispose: () => {} },
      { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions, mcpTools }
    );

    assert.deepEqual(await core.prompt({
      roomId: `room-${harnessId}`, workspaceId: "workspace-1", workspaceName: "Remote project", workspaceAgentIds: [agent.id],
      agentIds: [agent.id], text: "Check the workspace", language: "en", workspaceFolders: []
    }), { accepted: true });
    assert.equal(connections.length, 1);
    assert.equal(connections[0].status, "busy");
    assert.match(connections[0].promptText, /Check the workspace/);
    assert.ok(events.some((event) => event.type === "session_update" && event.agentId === agent.id));

    core.cancelAgent(`room-${harnessId}`, agent.id);
    assert.equal(connections[0].cancelled, true);
    assert.equal(connections[0].status, "online");
    await new Promise((resolve) => setImmediate(resolve));
    sessions.dispose();
    assert.equal(connections[0].disposed, true);
    core.dispose();
  }
});

test("MCP transport commands enter the Core application use case", async () => {
  const registration = { roomId: "room-1", workspaceId: "workspace-1", agentId: "agent-1", language: "en", enabledTools: ["list_agents"] };
  const calls = [];
  const core = new CoreService(
    { sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} },
    { load: () => null },
    { getPendingQuestions: () => [] },
    { workspaceTodos: {}, remoteWorkspace: {}, workspaceFiles: {}, permissions: {}, mcpTools: { invoke: (...args) => { calls.push(args); return Promise.resolve({ agents: [] }); } } }
  );

  assert.deepEqual(await core.invokeMcpTool(registration, "list_agents", {}), { agents: [] });
  assert.deepEqual(calls, [[registration, "list_agents", {}]]);
});

test("workspace todo and remote-workspace UI use cases enter through Core ports", async () => {
  const calls = [];
  const workspaceTodos = {
    list: (...args) => { calls.push(["todos:list", ...args]); return []; },
    create: (...args) => { calls.push(["todos:create", ...args]); return { id: "todo-1" }; },
    update: (...args) => { calls.push(["todos:update", ...args]); return { id: "todo-1" }; },
    delete: (...args) => { calls.push(["todos:delete", ...args]); return { id: "todo-1" }; }
  };
  const remoteWorkspace = {
    listConnections: () => { calls.push(["remote:list"]); return []; },
    testConnection: async (...args) => { calls.push(["remote:test", ...args]); return { host: "example.test:22" }; },
    saveConnection: (...args) => { calls.push(["remote:save", ...args]); return { id: "ssh-1" }; },
    deleteConnection: (...args) => { calls.push(["remote:delete", ...args]); },
    browseDirectory: async (...args) => { calls.push(["remote:browse", ...args]); return { path: "/", entries: [] }; }
  };
  const core = new CoreService(
    { sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} },
    { load: () => null },
    { getPendingQuestions: () => [] },
    { workspaceTodos, remoteWorkspace, workspaceFiles: {}, permissions: { getPendingRequests: () => [] }, mcpTools }
  );

  core.listWorkspaceTodos("workspace-1");
  core.createWorkspaceTodo({ workspaceId: "workspace-1", title: "Plan", actorId: "local-user" });
  core.updateWorkspaceTodo({ workspaceId: "workspace-1", todoId: "todo-1", actorId: "local-user", status: "done" });
  core.deleteWorkspaceTodo("workspace-1", "todo-1", "local-user");
  core.listRemoteConnections();
  await core.testRemoteConnection({ name: "Build host", host: "example.test", port: 22, username: "milo", authMethod: "ssh-agent" });
  core.saveRemoteConnection({ name: "Build host", host: "example.test", port: 22, username: "milo", authMethod: "ssh-agent" }, "SHA256:fingerprint");
  core.deleteRemoteConnection("ssh-1");
  await core.browseRemoteDirectory("ssh-1", "/home/milo");

  assert.deepEqual(calls.map(([name]) => name), [
    "todos:list", "todos:create", "todos:update", "todos:delete",
    "remote:list", "remote:test", "remote:save", "remote:delete", "remote:browse"
  ]);
});

test("workspace file change notifications use the shared Core event stream", async () => {
  const received = [];
  const core = new CoreService(
    { sessions: { getStatus: () => ({}) }, harnessAdministration: {}, attachments: {}, communication: {} },
    { load: () => null },
    { getPendingQuestions: () => [] },
    {
      workspaceTodos: {}, remoteWorkspace: {}, permissions: { getPendingRequests: () => [] }, mcpTools: {},
      workspaceFiles: { watchWorkspace: async (_workspaceId, _subscriptionId, _targets, listener) => {
        listener({ workspaceId: "workspace-1", folderIndex: 0, relativePath: "notes.md", kind: "change", size: 12, modifiedAt: 5 });
        return () => {};
      } }
    }
  );
  core.subscribe((envelope) => received.push(envelope));

  const stop = await core.watchWorkspace("workspace-1", "watch-1", [{ folderIndex: 0, relativePath: "" }]);
  stop();

  assert.deepEqual(received, [{
    sequence: 1,
    event: { type: "workspace_file_changed", subscriptionId: "watch-1", change: { workspaceId: "workspace-1", folderIndex: 0, relativePath: "notes.md", kind: "change", size: 12, modifiedAt: 5 } }
  }]);
});
