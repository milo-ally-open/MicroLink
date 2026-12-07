import assert from "node:assert/strict";
import test from "node:test";
import { CoreService } from "./CoreService.ts";

test("Core snapshot includes current runtime, persisted data, and unresolved user decisions", () => {
  const status = { workspace: "C:/repo", agents: [] };
  const applicationData = { workspaces: [{ id: "w1" }], conversations: [], userProfile: { name: "Milo", avatar: "" }, language: "en" };
  const permission = { type: "permission_request", approvalId: "approval-1", roomId: "room-1", agentId: "agent-1", title: "Write file", description: "repo/a.ts", source: "client-fs", scope: "once", options: [] };
  const question = { type: "question_request", questionId: "question-1", roomId: "room-1", agentId: "agent-1", question: "Continue?", options: [], allowCustom: true };
  const core = new CoreService(
    { getStatus: () => status, getPendingPermissions: () => [permission] },
    { load: () => applicationData },
    { getPendingQuestions: () => [question] }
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

test("Core events are sequenced live without retaining a replay log", () => {
  const core = new CoreService({ getStatus: () => ({}), getPendingPermissions: () => [] }, { load: () => null }, { getPendingQuestions: () => [] });
  const received = [];
  const stop = core.subscribe((event) => received.push(event));
  core.publish({ type: "turn_complete", roomId: "room-1", agentId: "agent-1" });
  stop();
  core.publish({ type: "turn_complete", roomId: "room-2", agentId: "agent-1" });
  assert.deepEqual(received, [{ sequence: 1, event: { type: "turn_complete", roomId: "room-1", agentId: "agent-1" } }]);
  assert.equal(core.getSnapshot().sequence, 2);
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
    { getStatus: () => ({}), getPendingPermissions: () => [] },
    { load: () => null },
    { getPendingQuestions: () => [] },
    { workspaceTodos, remoteWorkspace }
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
