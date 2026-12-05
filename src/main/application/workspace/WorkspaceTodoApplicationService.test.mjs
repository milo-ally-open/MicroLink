import assert from "node:assert/strict";
import test from "node:test";
import { ApplicationEventBus } from "../events/ApplicationEventBus.ts";
import { WorkspaceTodoApplicationService } from "./WorkspaceTodoApplicationService.ts";
import { WorkspaceTodoError } from "../../domain/workspace/WorkspaceTodo.ts";

function fixture() {
  const rows = new Map();
  const events = [];
  const bus = new ApplicationEventBus();
  bus.subscribe((event) => events.push(event));
  const repository = {
    create(input) {
      const now = 100;
      const todo = { id: "todo-1", workspaceId: input.workspaceId, title: input.title, description: input.description, status: "open", createdByAgentId: input.actorId, updatedByAgentId: input.actorId, createdAt: now, updatedAt: now };
      rows.set(`${todo.workspaceId}:${todo.id}`, todo);
      return todo;
    },
    list(workspaceId) { return [...rows.values()].filter((todo) => todo.workspaceId === workspaceId); },
    get(workspaceId, todoId) { return rows.get(`${workspaceId}:${todoId}`) ?? null; },
    update(input) {
      const key = `${input.workspaceId}:${input.todoId}`;
      const current = rows.get(key);
      if (!current) throw new Error("Todo was not found in this workspace.");
      const updated = { ...current, ...input, updatedByAgentId: input.actorId, updatedAt: current.updatedAt + 1 };
      rows.set(key, updated);
      return updated;
    },
    delete(workspaceId, todoId) {
      const key = `${workspaceId}:${todoId}`;
      const todo = rows.get(key);
      if (!todo) throw new Error("Todo was not found in this workspace.");
      rows.delete(key);
      return todo;
    }
  };
  return { todos: new WorkspaceTodoApplicationService(repository, bus), events };
}

test("application todo use cases validate, scope, and publish one event per mutation", () => {
  const { todos, events } = fixture();
  const todo = todos.create({ workspaceId: "workspace-a", title: "  Review  ", actorId: "agent-a" });
  assert.equal(todo.title, "Review");
  assert.equal(todos.list("workspace-a").length, 1);
  assert.equal(todos.list("workspace-b").length, 0);
  assert.throws(() => todos.get("workspace-b", todo.id), (error) => error instanceof WorkspaceTodoError && error.code === "NOT_FOUND");
  todos.update({ workspaceId: "workspace-a", todoId: todo.id, actorId: "human", status: "in_progress" });
  todos.complete("workspace-a", todo.id, "agent-a");
  todos.reopen("workspace-a", todo.id, "human");
  todos.delete("workspace-a", todo.id, "human");
  assert.deepEqual(events.map(({ type }) => type), [
    "WorkspaceTodoCreated", "WorkspaceTodoUpdated", "WorkspaceTodoUpdated", "WorkspaceTodoUpdated", "WorkspaceTodoDeleted"
  ]);
  assert.ok(events.every((event) => event.workspaceId === "workspace-a"));
});

test("application todo use cases reject invalid mutations with stable codes", () => {
  const { todos } = fixture();
  assert.throws(() => todos.create({ workspaceId: "workspace-a", title: "  ", actorId: "agent-a" }), (error) => error.code === "INVALID_INPUT");
  assert.throws(() => todos.update({ workspaceId: "workspace-a", todoId: "todo-1", actorId: "agent-a" }), (error) => error.code === "INVALID_INPUT");
  assert.throws(() => todos.delete("workspace-a", "missing", "agent-a"), (error) => error.code === "NOT_FOUND");
});
