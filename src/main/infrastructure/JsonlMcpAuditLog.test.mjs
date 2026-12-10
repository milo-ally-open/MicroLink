import assert from "node:assert/strict";
import { mkdtemp, readFile, rmdir, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { JsonlMcpAuditLog } from "./JsonlMcpAuditLog.ts";

test("MCP audit log appends scoped metadata without request or result content", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "vibestudio-mcp-audit-"));
  const logDirectory = path.join(directory, "logs");
  const logPath = path.join(logDirectory, "mcp-audit.jsonl");
  const audit = new JsonlMcpAuditLog(logPath);
  try {
    await Promise.all([
      audit.write({ startedAt: 100, durationMs: 12, sourceAgentId: "agent-a", roomId: "room-a", workspaceId: "workspace-a", toolId: "workspace_todo_create", outcome: "succeeded" }),
      audit.write({ startedAt: 200, durationMs: 8, sourceAgentId: "agent-a", roomId: "room-a", workspaceId: "workspace-a", toolId: "workspace_todo_list", outcome: "failed", errorCode: "INVALID_INPUT" })
    ]);
    const records = (await readFile(logPath, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));
    assert.equal(records.length, 2);
    assert.deepEqual(records.map(({ toolId }) => toolId), ["workspace_todo_create", "workspace_todo_list"]);
    assert.equal(records[0].workspaceId, "workspace-a");
    assert.equal(records[1].errorCode, "INVALID_INPUT");
    assert.equal("input" in records[0], false);
    assert.equal("result" in records[0], false);
  } finally {
    await unlink(logPath);
    await rmdir(logDirectory);
    await rmdir(directory);
  }
});
