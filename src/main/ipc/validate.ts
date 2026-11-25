// MicroLink IPC payloads arrive from the renderer, which is not trusted to send
// well-formed ids or paths. Each helper throws the message the handler would
// otherwise repeat, so the channel map stays readable.

import { isHarnessId } from "../services/acp/common/HarnessRegistry";
import type { HarnessId } from "../../shared/types";
import type { WorkspaceWatchTarget } from "../../shared/types";

const AGENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_PATH_LENGTH = 4096;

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

export function requireFilePath(value: unknown, message: string): string {
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH) throw new Error(message);
  return value;
}

export function requireText(value: unknown, message: string): string {
  if (typeof value !== "string") throw new Error(message);
  return value;
}
