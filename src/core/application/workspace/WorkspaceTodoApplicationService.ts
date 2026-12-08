import type { WorkspaceTodo, WorkspaceTodoStatus } from "../../../shared/contracts/workspace";
import type { ApplicationEventPublisher } from "../events/ApplicationEventBus";
import type { WorkspaceTodoPort } from "../ports/WorkspaceTodoPort";
import type { WorkspaceTodoToolPort } from "../ports/WorkspaceTodoToolPort";
import { assertActorId, assertTodoId, assertTodoStatus, assertWorkspaceId, normalizeTodoTitle, validateTodoDescription, WorkspaceTodoError } from "../../domain/workspace/WorkspaceTodo.ts";

export interface WorkspaceTodoRepository {
  create(input: { workspaceId: string; title: string; description: string; actorId: string }): WorkspaceTodo;
  list(workspaceId: string, query?: string): WorkspaceTodo[];
  get(workspaceId: string, todoId: string): WorkspaceTodo | null;
  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo;
  delete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo;
  claimNext(workspaceId: string, actorId: string): WorkspaceTodo | null;
  completeClaim(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo;
  releaseClaim(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo;
}

/** Shared business rules for GUI and MCP workspace-todo operations. */
export class WorkspaceTodoApplicationService implements WorkspaceTodoPort, WorkspaceTodoToolPort {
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

  claimNext(workspaceId: string, actorId: string): WorkspaceTodo | null {
    assertWorkspaceId(workspaceId);
    assertActorId(actorId);
    const todo = this.repository.claimNext(workspaceId, actorId);
    if (todo) this.events.publish({ type: "WorkspaceTodoUpdated", workspaceId, todoId: todo.id, actorId });
    return todo;
  }

  completeClaim(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    assertWorkspaceId(workspaceId);
    assertTodoId(todoId);
    assertActorId(actorId);
    const todo = this.repository.completeClaim(workspaceId, todoId, actorId);
    this.events.publish({ type: "WorkspaceTodoUpdated", workspaceId, todoId, actorId });
    return todo;
  }

  releaseClaim(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    assertWorkspaceId(workspaceId);
    assertTodoId(todoId);
    assertActorId(actorId);
    const todo = this.repository.releaseClaim(workspaceId, todoId, actorId);
    this.events.publish({ type: "WorkspaceTodoUpdated", workspaceId, todoId, actorId });
    return todo;
  }
}
