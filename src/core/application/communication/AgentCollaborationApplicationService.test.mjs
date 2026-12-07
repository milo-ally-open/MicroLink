import test from "node:test";
import assert from "node:assert/strict";
import { AgentCollaborationApplicationService } from "./AgentCollaborationApplicationService.ts";

const context = {
  workspaceId: "workspace-a",
  workspaceName: "Research",
  language: "en",
  userName: "Milo",
  members: [
    { id: "agent-a", name: "Writer" },
    { id: "agent-b", name: "Reviewer" }
  ]
};

test("collaboration discovery is scoped to the active room and excludes the caller", () => {
  const service = new AgentCollaborationApplicationService({
    getAgentStatus: (_roomId, agentId) => agentId === "agent-b" ? "busy" : "online",
    deliverMessage: async () => true
  });
  service.setRoomContext("room-a", context);

  assert.deepEqual(service.listAgents("room-a", "agent-a"), [{ id: "agent-b", name: "Reviewer", status: "busy" }]);
  assert.deepEqual(service.listAgents("room-b", "agent-a"), []);
  service.dispose();
});

test("send_message validates membership and queues FIFO until the runtime is available", async () => {
  const deliveries = [];
  let available = false;
  let releaseFirstAttempt;
  let deliveryCalls = 0;
  const service = new AgentCollaborationApplicationService({
    getAgentStatus: () => "online",
    deliverMessage: async (input) => {
      deliveries.push(input);
      deliveryCalls += 1;
      if (deliveryCalls === 1) return new Promise((resolve) => { releaseFirstAttempt = resolve; });
      return available;
    }
  });
  service.setRoomContext("room-a", context);

  assert.throws(() => service.sendMessage("room-a", "agent-a", "agent-a", "Self"), { code: "SELF_MESSAGE" });
  assert.throws(() => service.sendMessage("room-a", "agent-outside", "agent-b", "Outside"), { code: "NOT_A_MEMBER" });
  assert.throws(() => service.sendMessage("room-a", "agent-a", "agent-b", "  "), { code: "INVALID_MESSAGE" });
  service.sendMessage("room-a", "agent-a", "agent-b", "First");
  service.sendMessage("room-a", "agent-a", "agent-b", "Second");
  assert.deepEqual(deliveries.map(({ message }) => message), ["First"]);
  releaseFirstAttempt(false);
  await new Promise((resolve) => setImmediate(resolve));

  available = true;
  await service.flush("room-a", "agent-b");
  assert.deepEqual(deliveries.slice(-2).map(({ message }) => message), ["First", "Second"]);
  assert.equal(deliveries.at(-1)?.context.workspaceId, "workspace-a");
  assert.match(deliveries[0].prompt, /Writer/);
  assert.match(deliveries[0].prompt, /Reviewer/);
  assert.match(deliveries[0].prompt, /First/);
  service.dispose();
});

test("per-Agent collaboration queues have a bounded capacity and clear with the room", async () => {
  const service = new AgentCollaborationApplicationService({
    getAgentStatus: () => "offline",
    deliverMessage: async () => false
  });
  service.setRoomContext("room-a", context);
  for (let index = 0; index < 10; index += 1) service.sendMessage("room-a", "agent-a", "agent-b", `Message ${index}`);
  assert.throws(() => service.sendMessage("room-a", "agent-a", "agent-b", "Overflow"), { code: "QUEUE_FULL" });
  service.clearRoom("room-a");
  assert.deepEqual(service.listAgents("room-a", "agent-a"), []);
  assert.throws(() => service.sendMessage("room-a", "agent-a", "agent-b", "No context"), { code: "NO_CONTEXT" });
  service.dispose();
});
