import type { WorkspaceTodoStatus } from "../../../shared/contracts/workspace";

export type WorkspaceTodoErrorCode = "INVALID_INPUT" | "NOT_FOUND" | "CLAIM_CONFLICT" | "CLAIM_REQUIRED";
const TODO_STATUSES: readonly WorkspaceTodoStatus[] = ["open", "in_progress", "done"];

export class WorkspaceTodoError extends Error {
  readonly code: WorkspaceTodoErrorCode;

  constructor(code: WorkspaceTodoErrorCode, message: string) {
    super(message);
    this.name = "WorkspaceTodoError";
    this.code = code;
  }
}

export function assertWorkspaceId(value: string): void { requireIdentifier(value, "workspaceId"); }
export function assertTodoId(value: string): void { requireIdentifier(value, "todoId"); }
export function assertActorId(value: string): void { requireIdentifier(value, "actorId"); }

export function normalizeTodoTitle(title: string): string {
  if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
    throw new WorkspaceTodoError("INVALID_INPUT", "Workspace todo title must contain 1 to 200 characters.");
  }
  return title.trim();
}

export function validateTodoDescription(description: string): string {
  if (typeof description !== "string" || description.length > 5000) {
    throw new WorkspaceTodoError("INVALID_INPUT", "Workspace todo description cannot exceed 5000 characters.");
  }
  return description;
}

export function assertTodoStatus(status: WorkspaceTodoStatus): void {
  if (!TODO_STATUSES.includes(status)) {
    throw new WorkspaceTodoError("INVALID_INPUT", "Invalid workspace todo status.");
  }
}

function requireIdentifier(value: string, field: string): void {
  if (typeof value !== "string" || !value.trim() || value.length > 160) {
    throw new WorkspaceTodoError("INVALID_INPUT", `Invalid ${field}.`);
  }
}
