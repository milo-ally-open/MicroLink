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

/** MicroLink's list_agents returns a JSON roster with id, name, and status. */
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
