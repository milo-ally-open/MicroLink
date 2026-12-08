import type { CoreEvent } from "../../shared/contracts/events";

/**
 * ACP events can carry tool output, images and whole file contents. The renderer
 * only needs a bounded view of that, so every event is sanitized once before it
 * crosses IPC: oversized strings are truncated, binary payloads replaced, and
 * deep or wide structures cut down to a fixed budget.
 */

type EventSanitizeBudget = { remainingChars: number; remainingNodes: number };

function sanitizeEventValue(value: unknown, key: string, depth: number, budget: EventSanitizeBudget): unknown {
  if (budget.remainingNodes <= 0 || budget.remainingChars <= 0) return "[IPC event data omitted]";
  budget.remainingNodes -= 1;
  budget.remainingChars = Math.max(0, budget.remainingChars - Math.min(key.length, 512) - 8);
  if (typeof value === "string") {
    let safe = value.replace(/(data:image\/[a-z0-9.+-]+;base64,)[a-z0-9+/=\r\n]{256,}/gi, "$1[image payload omitted]");
    safe = safe.replace(
      /("(?:result|b64_json|base64|image|image_data|data)"\s*:\s*")([a-z0-9+/=_-]{512,})(")/gi,
      (_match, prefix: string, payload: string, suffix: string) => `${prefix}[image payload omitted; ${payload.length} characters]${suffix}`
    );
    const startsLikeBase64 = /^[a-z0-9+/=_-]{512}/i.test(safe);
    if (safe.length > 256 && (/^(?:result|b64_json|base64|image|image_data|data)$/i.test(key) || startsLikeBase64) && startsLikeBase64) {
      safe = `[binary payload omitted; ${safe.length} characters]`;
    }
    if (safe.length > 128_000) safe = `${safe.slice(0, 128_000)}\n[IPC text truncated; ${safe.length - 128_000} characters omitted]`;
    if (safe.length > budget.remainingChars) {
      const suffix = "[IPC event data omitted]";
      safe = `${safe.slice(0, Math.max(0, budget.remainingChars - suffix.length))}${suffix}`;
    }
    budget.remainingChars = Math.max(0, budget.remainingChars - safe.length);
    return safe;
  }
  if (!value || typeof value !== "object") return value;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    budget.remainingChars = Math.max(0, budget.remainingChars - 32);
    return "[binary event data omitted]";
  }
  if (depth >= 16) return "[nested tool data omitted]";
  if (Array.isArray(value)) {
    const safe: unknown[] = [];
    for (const item of value.slice(0, 500)) {
      if (budget.remainingNodes <= 0 || budget.remainingChars <= 0) break;
      safe.push(sanitizeEventValue(item, "", depth + 1, budget));
    }
    if (safe.length < value.length) safe.push(`[${value.length - safe.length} more items omitted]`);
    return safe;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const safe: Record<string, unknown> = {};
  let visited = 0;
  for (const [childKey, childValue] of entries.slice(0, 300)) {
    if (budget.remainingNodes <= 0 || budget.remainingChars <= 0) break;
    const safeKey = childKey.length > 512 ? `${childKey.slice(0, 500)}…` : childKey;
    safe[safeKey] = sanitizeEventValue(childValue, safeKey, depth + 1, budget);
    visited += 1;
  }
  if (visited < entries.length) safe._omittedFields = entries.length - visited;
  return safe;
}

export function sanitizeEventForRenderer(event: CoreEvent): CoreEvent {
  return sanitizeEventValue(event, "", 0, { remainingChars: 2 * 1024 * 1024, remainingNodes: 20_000 }) as CoreEvent;
}
