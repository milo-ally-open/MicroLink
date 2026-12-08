import assert from "node:assert/strict";
import test from "node:test";
import { McpToolApplicationService, McpToolApplicationError } from "./McpToolApplicationService.ts";

const registration = (enabledTools, language = "en") => ({ roomId: "room-1", workspaceId: "workspace-1", agentId: "agent-1", language, enabledTools });

function createService({ permissionMode = "workspace-write", codexMode = "ask", permissionResult = "allow_once" } = {}) {
  const calls = [];
  const service = new McpToolApplicationService({
    todos: {},
    communication: { listAgents: () => [], sendMessage: () => ({ messageId: "message-1" }) },
    questions: { ask: async () => "answer", getPendingQuestions: () => [], answer: () => {}, dispose: () => {} },
    remote: {
      listConnections: () => [{ id: "ssh-1", name: "Build host" }],
      listDirectory: async () => [],
      readFile: async () => ({ content: "" }),
      writeFile: async (...args) => { calls.push(["writeFile", ...args]); return { revision: "r1" }; },
      executeCommand: async (...args) => { calls.push(["executeCommand", ...args]); return { exitCode: 0, stdout: "ok", stderr: "", outputTruncated: false }; },
      assertPathLinked: (...args) => calls.push(["assertPathLinked", ...args])
    },
    permissions: { request: async (request) => { calls.push(["permission", request]); return permissionResult; }, getPendingRequests: () => [], answer: () => {}, cancelAll: () => {} },
    agentPolicy: { getPermissionProfile: () => ({ mode: permissionMode, codexMode, readOnlyFolders: [], harnessProfile: "codex" }) },
    events: { publish: (event) => calls.push(["event", event]) }
  });
  return { service, calls };
}

test("Core rechecks the Agent permission profile before remote writes and commands", async () => {
  const { service, calls } = createService({ permissionMode: "read-only" });
  await assert.rejects(service.invoke(registration(["workspace_remote_write_file"]), "workspace_remote_write_file", { connection_id: "ssh-1", path: "/work/a.txt", content: "x" }), (error) => error instanceof McpToolApplicationError && error.code === "PERMISSION_DENIED");
  await assert.rejects(service.invoke(registration(["workspace_remote_exec"]), "workspace_remote_exec", { connection_id: "ssh-1", cwd: "/work", command: "pwd" }), (error) => error instanceof McpToolApplicationError && error.code === "PERMISSION_DENIED");
  assert.equal(calls.some(([kind]) => kind === "writeFile" || kind === "executeCommand"), false);
});

test("workspace-write remote commands use the shared one-time permission request", async () => {
  const { service, calls } = createService();
  const result = await service.invoke(registration(["workspace_remote_exec"], "en"), "workspace_remote_exec", { connection_id: "ssh-1", cwd: "/work", command: "pwd" });
  const approval = calls.find(([kind]) => kind === "permission")?.[1];
  assert.equal(result.exitCode, 0);
  assert.equal(approval.source, "remote-command");
  assert.equal(approval.scope, "once");
  assert.equal(approval.description, "Run on Build host from /work?\n\nCommand: pwd");
  assert.equal(calls.some(([kind]) => kind === "executeCommand"), true);
});

test("full-access Agent runs a remote command without creating an approval", async () => {
  const { service, calls } = createService({ permissionMode: "danger-full-access" });
  await service.invoke(registration(["workspace_remote_exec"]), "workspace_remote_exec", { connection_id: "ssh-1", cwd: "/work", command: "pwd" });
  assert.equal(calls.some(([kind]) => kind === "permission"), false);
  assert.equal(calls.some(([kind]) => kind === "executeCommand"), true);
});

test("MCP tools cannot be invoked outside the registered Agent capability set", async () => {
  const { service } = createService();
  await assert.rejects(service.invoke(registration([]), "workspace_remote_exec", { connection_id: "ssh-1", cwd: "/work", command: "pwd" }), (error) => error instanceof McpToolApplicationError && error.code === "TOOL_NOT_ENABLED");
});
