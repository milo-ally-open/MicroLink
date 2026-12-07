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
