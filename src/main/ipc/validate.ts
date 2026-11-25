// MicroLink IPC payloads arrive from the renderer, which is not trusted to send
// well-formed ids or paths. Each helper throws the message the handler would
// otherwise repeat, so the channel map stays readable.

import { HARNESS_ID_PATTERN } from "../services/acp/common/HarnessRegistry";

const AGENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_PATH_LENGTH = 4096;

export function requireHarnessId(value: unknown, message: string): string {
  if (typeof value !== "string" || !HARNESS_ID_PATTERN.test(value)) throw new Error(message);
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

export function requireFilePath(value: unknown, message: string): string {
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH) throw new Error(message);
  return value;
}

export function requireText(value: unknown, message: string): string {
  if (typeof value !== "string") throw new Error(message);
  return value;
}
