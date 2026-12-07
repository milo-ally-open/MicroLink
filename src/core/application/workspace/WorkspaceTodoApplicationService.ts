import type { WorkspaceTodo, WorkspaceTodoStatus } from "../../../shared/contracts/workspace";
import type { ApplicationEventPublisher } from "../events/ApplicationEventBus";
import type { WorkspaceTodoPort } from "../ports/WorkspaceTodoPort";
import { assertActorId, assertTodoId, assertTodoStatus, assertWorkspaceId, normalizeTodoTitle, validateTodoDescription, WorkspaceTodoError } from "../../domain/workspace/WorkspaceTodo.ts";

export interface WorkspaceTodoRepository {
  create(input: { workspaceId: string; title: string; description: string; actorId: string }): WorkspaceTodo;
  list(workspaceId: string, query?: string): WorkspaceTodo[];
  get(workspaceId: string, todoId: string): WorkspaceTodo | null;
  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo;
  delete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo;
}

export type MaybePromise<T> = T | Promise<T>;

/** Port consumed by MCP adapters; supports in-process use cases and process RPC proxies. */
export interface WorkspaceTodoToolPort {
  create(input: { workspaceId: string; title: string; description?: string; actorId: string }): MaybePromise<WorkspaceTodo>;
  list(workspaceId: string, query?: string): MaybePromise<WorkspaceTodo[]>;
  get(workspaceId: string, todoId: string): MaybePromise<WorkspaceTodo>;
  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): MaybePromise<WorkspaceTodo>;
  complete(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  reopen(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
  delete(workspaceId: string, todoId: string, actorId: string): MaybePromise<WorkspaceTodo>;
}

/** Shared business rules for GUI and MCP workspace-todo operations. */
export class WorkspaceTodoApplicationService implements WorkspaceTodoPort {
  private readonly repository: WorkspaceTodoRepository;
  private readonly events: ApplicationEventPublisher;

  constructor(repository: WorkspaceTodoRepository, events: ApplicationEventPublisher) {
    this.repository = repository;
    this.events = events;
  }

  list(workspaceId: string, query = ""): WorkspaceTodo[] {
    assertWorkspaceId(workspaceId);
    return this.repository.list(workspaceId, query);
  }

  get(workspaceId: string, todoId: string): WorkspaceTodo {
    assertWorkspaceId(workspaceId);
    assertTodoId(todoId);
    const todo = this.repository.get(workspaceId, todoId);
    if (!todo) throw new WorkspaceTodoError("NOT_FOUND", "Todo was not found in this workspace.");
    return todo;
  }

  create(input: { workspaceId: string; title: string; description?: string; actorId: string }): WorkspaceTodo {
    assertWorkspaceId(input.workspaceId);
    assertActorId(input.actorId);
    const title = normalizeTodoTitle(input.title);
    const description = validateTodoDescription(input.description ?? "");
    const todo = this.repository.create({ ...input, title, description });
    this.events.publish({ type: "WorkspaceTodoCreated", workspaceId: todo.workspaceId, todoId: todo.id, actorId: input.actorId });
    return todo;
  }

  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo {
    assertWorkspaceId(input.workspaceId);
    assertTodoId(input.todoId);
    assertActorId(input.actorId);
    if (input.title === undefined && input.description === undefined && input.status === undefined) {
      throw new WorkspaceTodoError("INVALID_INPUT", "Provide at least one workspace todo field to update.");
    }
    const normalized = {
      ...input,
      ...(input.title === undefined ? {} : { title: normalizeTodoTitle(input.title) }),
      ...(input.description === undefined ? {} : { description: validateTodoDescription(input.description) })
    };
    if (input.status !== undefined) assertTodoStatus(input.status);
    // Resolve first to consistently map missing and cross-workspace IDs to NOT_FOUND.
    this.get(input.workspaceId, input.todoId);
    const todo = this.repository.update(normalized);
    this.events.publish({ type: "WorkspaceTodoUpdated", workspaceId: todo.workspaceId, todoId: todo.id, actorId: input.actorId });
    return todo;
  }

  complete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    return this.update({ workspaceId, todoId, actorId, status: "done" });
  }

  reopen(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    return this.update({ workspaceId, todoId, actorId, status: "open" });
  }

  delete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    assertWorkspaceId(workspaceId);
    assertTodoId(todoId);
    assertActorId(actorId);
    this.get(workspaceId, todoId);
    const deleted = this.repository.delete(workspaceId, todoId, actorId);
    this.events.publish({ type: "WorkspaceTodoDeleted", workspaceId, todoId, actorId });
    return deleted;
  }
}
