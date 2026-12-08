import type { WorkspaceTodo, WorkspaceTodoStatus } from "../../../shared/contracts/workspace";

export type MaybePromise<T> = T | Promise<T>;

/** Workspace todo capabilities shared by the in-process Core and MCP transport adapter. */
export interface WorkspaceTodoToolPort {
  create(input: { workspaceId: string; title: string; description?: string; actorId: string }): MaybePromise<WorkspaceTodo>;
  list(workspaceId: string, query?: string): MaybePromise<WorkspaceTodo[]>;
  get(workspaceId: string, todoId: string): MaybePromise<WorkspaceTodo>;
  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): MaybePromise<WorkspaceTodo>;
  complete(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  reopen(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  delete(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  claimNext(workspaceId: string, actorId: string): MaybePromise<WorkspaceTodo | null>;
  completeClaim(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  releaseClaim(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
}
