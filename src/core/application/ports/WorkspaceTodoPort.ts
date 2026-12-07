import type { WorkspaceTodo, WorkspaceTodoStatus } from "../../../shared/contracts/workspace";

/** Transport-neutral workspace todo operations exposed by Core. */
export interface WorkspaceTodoPort {
  list(workspaceId: string): WorkspaceTodo[];
  create(input: { workspaceId: string; title: string; description?: string; actorId: string }): WorkspaceTodo;
  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo;
  delete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo;
}
