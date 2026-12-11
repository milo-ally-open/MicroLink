import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { projectCoreEventForConnection, scopeWorkspaceWatchId } from "./coreEventRouting.ts";

test("plugin refresh is exposed on the Vibe Studio desktop API", async () => {
  const preload = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  const desktopMethods = preload.match(/const desktopMethods\s*(?::[^=]+)?=\s*\[([\s\S]*?)\]/);

  assert.ok(desktopMethods, "desktop API method list exists");
  assert.match(desktopMethods[1], /["']refreshPlugin["']/);
});

test("workspace watch event ids are scoped to their Core renderer connection", () => {
  const change = { workspaceId: "workspace-1", folderIndex: 0, relativePath: "notes.md", kind: "change", size: 10, modifiedAt: 2 };
  const envelope = { sequence: 8, event: { type: "workspace_file_changed", subscriptionId: scopeWorkspaceWatchId("window-a", "watch-1"), change } };

  assert.deepEqual(projectCoreEventForConnection(envelope, "window-a"), {
    sequence: 8,
    event: { type: "workspace_file_changed", subscriptionId: "watch-1", change }
  });
  assert.equal(projectCoreEventForConnection(envelope, "window-b"), null);
});

test("unscoped Core events pass through every connected renderer", () => {
  const envelope = { sequence: 9, event: { type: "turn_complete", roomId: "room-1", agentId: "agent-1" } };
  assert.equal(projectCoreEventForConnection(envelope, "window-a"), envelope);
});
