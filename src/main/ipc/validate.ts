// VibeStudio IPC payloads arrive from the renderer, which is not trusted to send
// well-formed ids or paths. Each helper throws the message the handler would
// otherwise repeat, so the channel map stays readable.

import { isHarnessId } from "../../core/domain/harness/HarnessConfiguration.ts";
import type { HarnessId } from "../../shared/contracts/harness";
import type { StartAttachmentUploadRequest } from "../../shared/contracts/acp";
import { PERSISTED_CHAT_MESSAGE_KINDS, type ApplicationDataCommand, type PersistedAppData } from "../../shared/contracts/application.ts";
import type { WorkspaceWatchTarget } from "../../shared/contracts/workspace";

const AGENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_PATH_LENGTH = 4096;
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_ATTACHMENT_CHUNK_BYTES = 768 * 1024;
const MAX_APP_WORKSPACES = 200;
const MAX_APP_CONVERSATIONS = 500;
const MAX_CONVERSATION_MESSAGES = 20_000;
const MAX_APP_MESSAGES = 100_000;
const MAX_MESSAGE_FIELD_LENGTH = 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function requireHarnessId(value: unknown, message: string): HarnessId {
  if (!isHarnessId(value)) throw new Error(message);
  return value;
}

export function requireAgentId(value: unknown, message: string): string {
  if (typeof value !== "string" || !AGENT_ID_PATTERN.test(value)) throw new Error(message);
  return value;
}

export function requireConversationId(value: unknown, message: string): string {
  if (typeof value !== "string" || !CONVERSATION_ID_PATTERN.test(value)) throw new Error(message);
  return value;
}

export function requireWorkspaceId(value: unknown, message: string): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(value)) throw new Error(message);
  return value;
}

export function requireWorkspaceFolderIndex(value: unknown, message: string): number {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= 20) throw new Error(message);
  return value as number;
}

export function requireWorkspaceWatchTargets(value: unknown, message: string): WorkspaceWatchTarget[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 512) throw new Error(message);
  return value.map((target) => {
    if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error(message);
    const candidate = target as Record<string, unknown>;
    if (!Number.isInteger(candidate.folderIndex) || (candidate.folderIndex as number) < 0 || (candidate.folderIndex as number) >= 20) throw new Error(message);
    if (typeof candidate.relativePath !== "string" || candidate.relativePath.length > MAX_PATH_LENGTH) throw new Error(message);
    return { folderIndex: candidate.folderIndex as number, relativePath: candidate.relativePath };
  });
}

export function requireAttachmentUploadRequest(value: unknown, message: string): StartAttachmentUploadRequest {
  if (!isRecord(value) || !Array.isArray(value.workspaceFolders) || value.workspaceFolders.length < 1 || value.workspaceFolders.length > 32 ||
    value.workspaceFolders.some((folder) => typeof folder !== "string" || folder.length < 1 || folder.length > MAX_PATH_LENGTH) ||
    typeof value.name !== "string" || value.name.length < 1 || value.name.length > 512 || /[\0\r\n]/.test(value.name) ||
    typeof value.mimeType !== "string" || value.mimeType.length < 1 || value.mimeType.length > 160 || /[\0\r\n]/.test(value.mimeType) ||
    !Number.isSafeInteger(value.byteSize) || (value.byteSize as number) < 1 || (value.byteSize as number) > MAX_ATTACHMENT_BYTES) {
    throw new Error(message);
  }
  return {
    workspaceFolders: value.workspaceFolders as string[],
    name: value.name,
    mimeType: value.mimeType,
    byteSize: value.byteSize as number
  };
}

export function requireUploadId(value: unknown, message: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new Error(message);
  return value;
}

export function requireUploadChunkIndex(value: unknown, message: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 100_000) throw new Error(message);
  return value as number;
}

export function requireUploadChunk(value: unknown, message: string): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength < 1 || value.byteLength > MAX_ATTACHMENT_CHUNK_BYTES) throw new Error(message);
  return value;
}

/** Validates the untrusted renderer snapshot before it reaches application persistence. */
export function requirePersistedAppData(value: unknown, message: string): PersistedAppData {
  if (!isRecord(value) || !Array.isArray(value.workspaces) || value.workspaces.length > MAX_APP_WORKSPACES ||
    !Array.isArray(value.conversations) || value.conversations.length > MAX_APP_CONVERSATIONS ||
    !isRecord(value.userProfile) || typeof value.userProfile.name !== "string" || value.userProfile.name.length > 180 ||
    typeof value.userProfile.avatar !== "string" || value.userProfile.avatar.length > 4 * 1024 * 1024 ||
    !["zh-CN", "en", "ja"].includes(String(value.language))) throw new Error(message);

  for (const workspace of value.workspaces) {
    if (!isRecord(workspace) || typeof workspace.id !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(workspace.id) ||
      typeof workspace.name !== "string" || workspace.name.length < 1 || workspace.name.length > 180 ||
      typeof workspace.description !== "string" || workspace.description.length > 4000 ||
      !Array.isArray(workspace.folders) || workspace.folders.length > 32 ||
      workspace.folders.some((folder) => typeof folder !== "string" || folder.length < 1 || folder.length > MAX_PATH_LENGTH) ||
      (workspace.memberAgentIds !== undefined && (!Array.isArray(workspace.memberAgentIds) || workspace.memberAgentIds.length > 128 || workspace.memberAgentIds.some((id) => typeof id !== "string" || !AGENT_ID_PATTERN.test(id))))) {
      throw new Error(message);
    }
  }

  const workspaceIds = new Set(value.workspaces.map((workspace) => isRecord(workspace) ? workspace.id : undefined));
  let messageCount = 0;
  for (const conversation of value.conversations) {
    if (!isRecord(conversation) || typeof conversation.id !== "string" || !CONVERSATION_ID_PATTERN.test(conversation.id) ||
      typeof conversation.workspaceId !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(conversation.workspaceId) ||
      (workspaceIds.size > 0 && !workspaceIds.has(conversation.workspaceId)) ||
      typeof conversation.title !== "string" || conversation.title.length > 180 ||
      !Array.isArray(conversation.agentIds) || conversation.agentIds.length > 128 || conversation.agentIds.some((id) => typeof id !== "string" || !AGENT_ID_PATTERN.test(id)) ||
      !Array.isArray(conversation.messages) || conversation.messages.length > MAX_CONVERSATION_MESSAGES) throw new Error(message);
    messageCount += conversation.messages.length;
    if (messageCount > MAX_APP_MESSAGES) throw new Error(message);
    for (const chatMessage of conversation.messages) {
      if (!isRecord(chatMessage) || typeof chatMessage.id !== "string" || chatMessage.id.length > 240 ||
        !PERSISTED_CHAT_MESSAGE_KINDS.includes(chatMessage.kind as typeof PERSISTED_CHAT_MESSAGE_KINDS[number]) ||
        typeof chatMessage.text !== "string" || chatMessage.text.length > MAX_MESSAGE_FIELD_LENGTH ||
        !Number.isFinite(chatMessage.createdAt)) throw new Error(message);
      for (const field of ["title", "detail", "traceInput", "traceOutput", "traceContent", "state"] as const) {
        const item = chatMessage[field];
        if (item !== undefined && (typeof item !== "string" || item.length > MAX_MESSAGE_FIELD_LENGTH)) throw new Error(message);
      }
      if (chatMessage.agentId !== undefined && (typeof chatMessage.agentId !== "string" || !AGENT_ID_PATTERN.test(chatMessage.agentId))) throw new Error(message);
      if (chatMessage.attachments !== undefined && (!Array.isArray(chatMessage.attachments) || chatMessage.attachments.length > 32 || chatMessage.attachments.some((attachment) =>
        !isRecord(attachment) || typeof attachment.name !== "string" || attachment.name.length > 512 ||
        typeof attachment.mimeType !== "string" || attachment.mimeType.length > 160 ||
        typeof attachment.path !== "string" || attachment.path.length > MAX_PATH_LENGTH ||
        (attachment.kind !== "image" && attachment.kind !== "file") ||
        (attachment.previewUrl !== undefined && (typeof attachment.previewUrl !== "string" || attachment.previewUrl.length > MAX_PATH_LENGTH))))) throw new Error(message);
    }
  }
  return value as unknown as PersistedAppData;
}

/** Validates Core application commands and enforces bounds before persistence. */
export function requireApplicationDataCommand(value: unknown, current: PersistedAppData | null, message: string): ApplicationDataCommand {
  if (!isRecord(value) || typeof value.type !== "string") throw new Error(message);
  if (value.type === "initialize") {
    if (current) return { type: "initialize", data: current };
    return { type: "initialize", data: requirePersistedAppData(value.data, message) };
  }
  if (!current) throw new Error(message);
  if (value.type === "mutate-workspaces") {
    if (!Array.isArray(value.upsert) || value.upsert.length > MAX_APP_WORKSPACES || !Array.isArray(value.deleteIds) || value.deleteIds.length > MAX_APP_WORKSPACES ||
      value.deleteIds.some((id) => typeof id !== "string" || id.length > 120)) throw new Error(message);
    const workspacesById = new Map(current.workspaces.filter(isRecord).map((workspace) => [String(workspace.id), workspace]));
    for (const id of value.deleteIds as string[]) workspacesById.delete(id);
    for (const workspace of value.upsert) {
      if (!isRecord(workspace) || typeof workspace.id !== "string" || workspace.id.length > 120) throw new Error(message);
      workspacesById.set(workspace.id, workspace);
    }
    const workspaces = [...workspacesById.values()];
    const fallbackId = workspaces.find((workspace) => isRecord(workspace) && typeof workspace.id === "string")?.id;
    const ids = new Set(workspaces.filter(isRecord).map((workspace) => workspace.id));
    const conversations = current.conversations.map((item) => {
      if (!isRecord(item) || ids.has(item.workspaceId) || typeof fallbackId !== "string") return item;
      return { ...item, workspaceId: fallbackId };
    });
    requirePersistedAppData({ ...current, workspaces, conversations }, message);
    return { type: "mutate-workspaces", upsert: value.upsert, deleteIds: value.deleteIds as string[] };
  }
  if (value.type === "mutate-conversations") {
    if (!Array.isArray(value.upsert) || value.upsert.length > MAX_APP_CONVERSATIONS || !Array.isArray(value.deleteIds) || value.deleteIds.length > MAX_APP_CONVERSATIONS ||
      value.deleteIds.some((id) => typeof id !== "string" || id.length > 120)) throw new Error(message);
    const conversationsById = new Map(current.conversations.filter(isRecord).map((conversation) => [String(conversation.id), conversation]));
    for (const id of value.deleteIds as string[]) conversationsById.delete(id);
    for (const conversation of value.upsert) {
      if (!isRecord(conversation) || typeof conversation.id !== "string" || conversation.id.length > 120) throw new Error(message);
      conversationsById.set(conversation.id, conversation);
    }
    const conversations = [...conversationsById.values()];
    requirePersistedAppData({ ...current, conversations }, message);
    return { type: "mutate-conversations", upsert: value.upsert, deleteIds: value.deleteIds as string[] };
  }
  if (value.type === "set-user-profile") {
    requirePersistedAppData({ ...current, userProfile: value.userProfile }, message);
    return { type: "set-user-profile", userProfile: value.userProfile as PersistedAppData["userProfile"] };
  }
  if (value.type === "set-language") {
    requirePersistedAppData({ ...current, language: value.language }, message);
    return { type: "set-language", language: value.language as PersistedAppData["language"] };
  }
  throw new Error(message);
}

export function requireFilePath(value: unknown, message: string): string {
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH || value.includes("\0")) throw new Error(message);
  return value;
}

export function requireText(value: unknown, message: string): string {
  if (typeof value !== "string") throw new Error(message);
  return value;
}
