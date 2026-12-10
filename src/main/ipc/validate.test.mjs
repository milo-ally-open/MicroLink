import assert from "node:assert/strict";
import test from "node:test";
import { PERSISTED_CHAT_MESSAGE_KINDS } from "../../shared/contracts/application.ts";
import {
  requireAttachmentUploadRequest,
  requireApplicationDataCommand,
  requireFilePath,
  requirePersistedAppData,
  requireUploadChunk,
  requireUploadChunkIndex,
  requireUploadId
} from "./validate.ts";

const errorMessage = "invalid payload";
const validState = () => ({
  workspaces: [{ id: "workspace_1", name: "Research", description: "", folders: ["E:/research"], createdAt: 1, updatedAt: 1 }],
  conversations: [{
    id: "room_1", workspaceId: "workspace_1", title: "Review", createdAt: 1, updatedAt: 1,
    agentIds: ["codex-agent"], messages: [{ id: "message_1", kind: "user", text: "Review this file", createdAt: 1 }]
  }],
  userProfile: { name: "Milo", avatar: "" },
  language: "en"
});

test("IPC accepts a well-formed persisted workspace snapshot", () => {
  assert.deepEqual(requirePersistedAppData(validState(), errorMessage), validState());
});

test("IPC rejects invalid identifiers and cross-workspace conversation references", () => {
  const invalidId = validState();
  invalidId.workspaces[0].id = "bad/id";
  assert.throws(() => requirePersistedAppData(invalidId, errorMessage), /invalid payload/);

  const crossWorkspace = validState();
  crossWorkspace.conversations[0].workspaceId = "another_workspace";
  assert.throws(() => requirePersistedAppData(crossWorkspace, errorMessage), /invalid payload/);
});

test("IPC accepts bounded Core application commands and rejects malformed mutations", () => {
  const current = validState();
  assert.deepEqual(requireApplicationDataCommand({ type: "set-language", language: "ja" }, current, errorMessage), { type: "set-language", language: "ja" });
  assert.throws(() => requireApplicationDataCommand({ type: "set-language", language: "fr" }, current, errorMessage), /invalid payload/);
  assert.throws(() => requireApplicationDataCommand({ type: "mutate-conversations", deleteIds: [], upsert: [{ ...current.conversations[0], workspaceId: "outside" }] }, current, errorMessage), /invalid payload/);
});

test("IPC persists every chat message kind, including connection checks and thinking rows", () => {
  const current = validState();
  const conversation = {
    ...current.conversations[0],
    messages: PERSISTED_CHAT_MESSAGE_KINDS.map((kind, index) => ({
      id: `message_${index}`,
      kind,
      text: kind === "connection_check" ? "Codex 连接成功" : "",
      createdAt: index + 1,
      ...(kind === "connection_check" || kind === "thinking" ? { agentId: "codex-agent", state: "working" } : {})
    }))
  };
  assert.deepEqual(
    requireApplicationDataCommand({ type: "mutate-conversations", upsert: [conversation], deleteIds: [] }, current, errorMessage),
    { type: "mutate-conversations", upsert: [conversation], deleteIds: [] }
  );
});

test("IPC bounds snapshot message fields and validates attachment metadata", () => {
  const oversized = validState();
  oversized.conversations[0].messages[0].text = "x".repeat(1024 * 1024 + 1);
  assert.throws(() => requirePersistedAppData(oversized, errorMessage), /invalid payload/);

  const invalidAttachment = validState();
  invalidAttachment.conversations[0].messages[0].attachments = [{ name: "x", mimeType: "image/png", path: "E:/x", kind: "video" }];
  assert.throws(() => requirePersistedAppData(invalidAttachment, errorMessage), /invalid payload/);
});

test("IPC validates upload payload and enforces byte limits", () => {
  const upload = { workspaceFolders: ["E:/research"], name: "plot.png", mimeType: "image/png", byteSize: 2048 };
  assert.deepEqual(requireAttachmentUploadRequest(upload, errorMessage), upload);
  assert.throws(() => requireAttachmentUploadRequest({ ...upload, byteSize: 20 * 1024 * 1024 + 1 }, errorMessage), /invalid payload/);
  assert.throws(() => requireAttachmentUploadRequest({ ...upload, workspaceFolders: ["x".repeat(4097)] }, errorMessage), /invalid payload/);
});

test("IPC validates chunk ids, sequence numbers, and bounded binary chunks", () => {
  const uploadId = "123e4567-e89b-42d3-a456-426614174000";
  assert.equal(requireUploadId(uploadId, errorMessage), uploadId);
  assert.equal(requireUploadChunkIndex(0, errorMessage), 0);
  assert.equal(requireUploadChunk(new Uint8Array([1, 2]), errorMessage).byteLength, 2);
  assert.throws(() => requireUploadId("not-an-id", errorMessage), /invalid payload/);
  assert.throws(() => requireUploadChunkIndex(-1, errorMessage), /invalid payload/);
  assert.throws(() => requireUploadChunkIndex(Number.MAX_SAFE_INTEGER + 1, errorMessage), /invalid payload/);
  assert.throws(() => requireUploadChunk(new Uint8Array(768 * 1024 + 1), errorMessage), /invalid payload/);
});

test("IPC rejects NUL bytes in filesystem paths", () => {
  assert.equal(requireFilePath("relative/file.txt", errorMessage), "relative/file.txt");
  assert.throws(() => requireFilePath("bad\0path", errorMessage), /invalid payload/);
});
