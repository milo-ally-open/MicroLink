import type { WorkspaceMcpOperationEvent } from "../../shared/contracts/events.ts";

function collectAgentToolOutputValues(value: unknown, depth = 0): unknown[] {
  if (depth > 6 || value == null) return [];
  if (typeof value === "string") {
    try { return collectAgentToolOutputValues(JSON.parse(value), depth + 1); }
    catch { return [value]; }
  }
  if (Array.isArray(value)) return value.flatMap((entry) => collectAgentToolOutputValues(entry, depth + 1));
  if (typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  return [record, ...["text", "content", "result", "structuredContent", "output"].flatMap((key) => collectAgentToolOutputValues(record[key], depth + 1))];
}

/** Match an ACP result wrapper to the result recorded by VibeStudio's MCP operation event. */
export function matchesWorkspaceMcpResultOutput(output: unknown, operation: WorkspaceMcpOperationEvent): boolean {
  if (output == null) return false;
  if (operation.status === "succeeded" && operation.result) {
    const expected = canonicalJson(operation.result);
    if (expected && collectOutputFingerprints(output).has(expected)) return true;
  }
  if (operation.status === "failed" && operation.error) {
    const expectedError = normalizeError(operation.error);
    return collectOutputTexts(output).some((text) => normalizeError(text).includes(expectedError));
  }
  return false;
}

function collectOutputTexts(value: unknown, texts: string[] = [], visited = new Set<object>(), depth = 0): string[] {
  if (depth > 8 || value == null) return texts;
  if (typeof value === "string") {
    try { collectOutputTexts(JSON.parse(value), texts, visited, depth + 1); }
    catch { texts.push(value); }
    return texts;
  }
  if (typeof value !== "object" || visited.has(value)) return texts;
  visited.add(value);
  const record = value as Record<string, unknown>;
  const nestedValues = Array.isArray(value)
    ? value
    : ["content", "result", "structuredContent", "output", "text"].flatMap((key) => key in record ? [record[key]] : []);
  for (const nested of nestedValues) collectOutputTexts(nested, texts, visited, depth + 1);
  return texts;
}

function normalizeError(value: string): string {
  return value.trim().replace(/^error:\s*/i, "").replace(/\s+/g, " ").toLocaleLowerCase();
}

function collectOutputFingerprints(value: unknown, fingerprints = new Set<string>(), visited = new Set<object>(), depth = 0): Set<string> {
  if (depth > 8 || value == null) return fingerprints;
  if (typeof value === "string") {
    try { collectOutputFingerprints(JSON.parse(value), fingerprints, visited, depth + 1); }
    catch { /* Text without a serialized payload cannot identify an MCP result. */ }
    return fingerprints;
  }
  if (typeof value !== "object" || visited.has(value)) return fingerprints;
  visited.add(value);
  const record = value as Record<string, unknown>;
  if (!Array.isArray(value)) {
    const canonical = canonicalJson(record);
    if (canonical) fingerprints.add(canonical);
  }
  const wrapperKeys = ["content", "result", "structuredContent", "output", "text"];
  const nestedValues = Array.isArray(value)
    ? value
    : wrapperKeys.flatMap((key) => key in record ? [record[key]] : []);
  for (const nested of nestedValues) {
    collectOutputFingerprints(nested, fingerprints, visited, depth + 1);
  }
  return fingerprints;
}

function canonicalJson(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const normalize = (entry: unknown): unknown => {
    if (Array.isArray(entry)) return entry.map(normalize);
    if (!entry || typeof entry !== "object") return entry;
    return Object.fromEntries(Object.entries(entry as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, nested]) => [key, normalize(nested)]));
  };
  try { return JSON.stringify(normalize(value)); } catch { return undefined; }
}

/** VibeStudio's list_agents returns a JSON roster with id, name, and status. */
export function isWorkspaceAgentListOutput(value: unknown, allowEmpty = false): boolean {
  if (Array.isArray(value)) return value.length ? value.every((item) => item && typeof item === "object" && "id" in item && "name" in item && "status" in item) : allowEmpty;
  if (typeof value === "string") {
    try { return isWorkspaceAgentListOutput(JSON.parse(value), allowEmpty); }
    catch { return false; }
  }
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (typeof record.text === "string" && isWorkspaceAgentListOutput(record.text, allowEmpty)) return true;
  return ["content", "result", "structuredContent", "output"].some((key) => isWorkspaceAgentListOutput(record[key], allowEmpty));
}

/** Workspace task results belong in the workspace task panel, not chat history. */
export function isWorkspaceTodoOutput(value: unknown): boolean {
  return collectAgentToolOutputValues(value).some((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const record = entry as Record<string, unknown>;
    if (Array.isArray(record.todos)) return true;
    // Create/get/update return `todo`, while delete returns `deletedTodo`.
    // Treat both as workspace-scoped task results so ACP activity fallbacks
    // never leak these calls into chat as generic or unknown tools.
    return [record.todo, record.deletedTodo].some((todo) => Boolean(todo && typeof todo === "object" && !Array.isArray(todo)
      && typeof (todo as Record<string, unknown>).id === "string"
      && typeof (todo as Record<string, unknown>).title === "string"));
  });
}
