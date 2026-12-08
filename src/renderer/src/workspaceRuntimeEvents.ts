import type { CoreEvent, WorkspaceMcpOperationEvent } from "../../shared/contracts/events";

export type WorkspaceRuntimeAction =
  | { type: "refresh_todos"; workspaceId: string }
  | { type: "apply_chat_operation"; event: WorkspaceMcpOperationEvent }
  | { type: "ignore" };

/** Converts transport events into workspace-specific renderer actions. */
export function routeWorkspaceRuntimeEvent(event: CoreEvent): WorkspaceRuntimeAction | null {
  if (event.type === "workspace_todo_changed") {
    return { type: "refresh_todos", workspaceId: event.workspaceId };
  }
  if (event.type === "workspace_mcp_operation") {
    return event.presentation === "todo_panel"
      ? { type: "ignore" }
      : { type: "apply_chat_operation", event };
  }
  return null;
}
