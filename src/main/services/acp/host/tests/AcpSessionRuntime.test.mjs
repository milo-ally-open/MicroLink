import assert from "node:assert/strict";
import test from "node:test";
import { AcpSessionRuntime } from "../AcpSessionRuntime.ts";

function makeConnection(roomId, agentId, language = "en") {
  return {
    roomId,
    agentId,
    language,
    status: "offline",
    disposed: false,
    cancelled: false,
    prompts: [],
    async start(initialMcpGroupIds = []) { this.initialMcpGroupIds = [...initialMcpGroupIds]; this.status = "online"; },
    cancel() { this.cancelled = true; },
    dispose() { this.disposed = true; this.status = "error"; },
    async prompt(text, userName) { this.prompts.push({ text, userName }); }
  };
}

const agent = { id: "codex", name: "Codex" };
const context = (workspaceKey, workspace = { id: workspaceKey }) => ({
  workspaceKey,
  workspaceId: "workspace-1",
  language: "en",
  workspace
});

test("ACP runtime reuses sessions within a room and disposes them when workspace scope changes", async () => {
  const created = [];
  const cancelledRooms = [];
  const runtime = new AcpSessionRuntime((configuration, roomId) => {
    const connection = makeConnection(roomId, configuration.id);
    created.push(connection);
    return connection;
  }, () => {}, (roomId) => cancelledRooms.push(roomId), () => {});
  runtime.setRoomContext("room-1", context("scope-a"));

  const first = await runtime.ensureSession("room-1", "codex", agent, undefined, ["vibe-studio-plan"]);
  const reused = await runtime.ensureSession("room-1", "codex", agent);
  assert.equal(reused, first);
  assert.deepEqual(first.initialMcpGroupIds, ["vibe-studio-plan"]);
  assert.equal(created.length, 1);
  assert.equal(runtime.getAgentStatus("room-1", "codex"), "online");

  runtime.setRoomContext("room-1", context("scope-b"));
  assert.equal(first.disposed, true);
  assert.deepEqual(cancelledRooms, ["room-1"]);
  const second = await runtime.ensureSession("room-1", "codex", agent);
  assert.notEqual(second, first);
  runtime.dispose();
  assert.equal(second.disposed, true);
});

test("ACP runtime invalidates sessions associated with a crashed MCP Host", async () => {
  const events = [];
  let connection;
  const runtime = new AcpSessionRuntime((_agent, roomId) => {
    connection = makeConnection(roomId, "codex");
    return connection;
  }, (event) => events.push(event), () => {}, () => {});
  runtime.setRoomContext("room-2", context("scope-c"));
  await runtime.ensureSession("room-2", "codex", agent);

  runtime.handleHostExit([{ roomId: "room-2", agentId: "codex" }], 17);
  assert.equal(connection.disposed, true);
  assert.equal(runtime.getAgentStatus("room-2", "codex"), "offline");
  assert.deepEqual(events, [{
    type: "agent_error",
    roomId: "room-2",
    agentId: "codex",
    message: "VibeStudio MCP Host exited (code 17). Send another message to reconnect."
  }]);
});

test("ACP runtime removes a session after its initial startup fails", async () => {
  let attempts = 0;
  const runtime = new AcpSessionRuntime((_agent, roomId) => {
    const connection = makeConnection(roomId, "codex");
    connection.start = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("launch failed");
      connection.status = "online";
    };
    return connection;
  }, () => {}, () => {}, () => {});
  runtime.setRoomContext("room-3", context("scope-d"));

  await assert.rejects(runtime.ensureSession("room-3", "codex", agent), /launch failed/);
  assert.equal(runtime.getAgentStatus("room-3", "codex"), "offline");
  assert.equal((await runtime.ensureSession("room-3", "codex", agent)).status, "online");
});
