import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DesktopNotificationService, DEFAULT_NOTIFICATION_PREFERENCES, normalizeNotificationPreferences, notificationForEvent } from "./desktopNotifications.ts";

test("notification preferences restore defaults and validate custom sounds", () => {
  assert.deepEqual(normalizeNotificationPreferences(null), DEFAULT_NOTIFICATION_PREFERENCES);
  assert.deepEqual(normalizeNotificationPreferences({ enabled: { question: false }, sound: { mode: "custom", path: "C:/tone.wav" } }), {
    enabled: { permission: true, question: false, complete: true, failure: true },
    sound: { mode: "custom", path: "C:/tone.wav" }
  });
  assert.deepEqual(normalizeNotificationPreferences({ sound: { mode: "custom", path: " " } }).sound, { mode: "default" });
});

test("desktop notifications are emitted only for hidden app and enabled categories", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-notifications-"));
  try {
    const received = [];
    const service = new DesktopNotificationService(path.join(directory, "preferences.json"), (message) => received.push(message));
    await service.load();
    const event = { type: "question_request", questionId: "q-1", roomId: "room-1", agentId: "agent-1", question: "Continue?", options: [], allowCustom: true };
    service.handle(event, false);
    service.handle(event, true);
    await service.update({ enabled: { question: false } });
    service.handle(event, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].roomId, "room-1");
    assert.equal(received[0].category, "question");
    assert.deepEqual(JSON.parse(await readFile(path.join(directory, "preferences.json"), "utf8")).enabled.question, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("permission, completion, and failure events map to discreet notifications", () => {
  const sound = { mode: "default" };
  const base = { roomId: "room-1", agentId: "agent-1" };
  assert.equal(notificationForEvent({ ...base, type: "permission_request", approvalId: "a-1", title: "Run", description: "command", source: "remote-command", scope: "once", options: [] }, sound).category, "permission");
  assert.equal(notificationForEvent({ ...base, type: "turn_complete" }, sound).category, "complete");
  assert.equal(notificationForEvent({ ...base, type: "agent_error", message: "details" }, sound).category, "failure");
  assert.equal(notificationForEvent({ type: "agent_status", ...base, status: "online" }, sound), null);
});

test("hidden completion notification includes the agent identity and assembled reply", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-notification-reply-"));
  try {
    const received = [];
    const service = new DesktopNotificationService(path.join(directory, "preferences.json"), (message) => received.push(message), (agentId) => ({ name: agentId === "agent-1" ? "白龙" : "Agent", avatar: "data:image/png;base64,avatar" }));
    await service.load();
    service.handle({ type: "session_update", roomId: "room-1", agentId: "agent-1", update: { kind: "message", mode: "append", messageId: "m1", content: [{ type: "text", text: "处理完成：" }] } }, false);
    service.handle({ type: "session_update", roomId: "room-1", agentId: "agent-1", update: { kind: "message", mode: "append", messageId: "m1", content: [{ type: "text", text: "修复已提交。" }] } }, false);
    service.handle({ type: "turn_complete", roomId: "room-1", agentId: "agent-1" }, true);
    assert.equal(received.length, 1);
    assert.equal(received[0].title, "白龙");
    assert.equal(received[0].body, "处理完成：修复已提交。");
    assert.equal(received[0].avatar, "data:image/png;base64,avatar");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
