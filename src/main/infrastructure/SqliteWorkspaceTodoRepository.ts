import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { WorkspaceTodo, WorkspaceTodoStatus } from "../../shared/contracts/workspace";
import type { WorkspaceTodoRepository } from "../../core/application/workspace/WorkspaceTodoApplicationService";
import type { SqliteDatabase } from "./SqliteDatabase";

/** Owns SQLite queries and transactions for the workspace-todo aggregate. */
export class SqliteWorkspaceTodoRepository implements WorkspaceTodoRepository {
  private readonly database: DatabaseSync;

  constructor(database: SqliteDatabase) { this.database = database.connection; }

  create(input: { workspaceId: string; title: string; description: string; actorId: string }): WorkspaceTodo {
    const now = Date.now();
    const todo: WorkspaceTodo = {
      id: randomUUID(), workspaceId: input.workspaceId, title: input.title, description: input.description,
      status: "open", createdByAgentId: input.actorId, updatedByAgentId: input.actorId, createdAt: now, updatedAt: now
    };
    this.withTransaction(() => {
      this.database.prepare("INSERT INTO workspace_todos (id, workspace_id, title, description, status, created_by_agent_id, updated_by_agent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(todo.id, todo.workspaceId, todo.title, todo.description, todo.status, todo.createdByAgentId, todo.updatedByAgentId, todo.createdAt, todo.updatedAt);
      this.writeAudit(todo, "created", input.actorId, now);
    });
    return todo;
  }

  list(workspaceId: string, query = ""): WorkspaceTodo[] {
    const escaped = escapeLike(query);
    const rows = this.database.prepare(`SELECT id, workspace_id AS workspaceId, title, description, status,
      created_by_agent_id AS createdByAgentId, updated_by_agent_id AS updatedByAgentId,
      created_at AS createdAt, updated_at AS updatedAt FROM workspace_todos
      WHERE workspace_id = ? AND (? = '' OR title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')
      ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, updated_at DESC LIMIT 500`)
      .all(workspaceId, query, `%${escaped}%`, `%${escaped}%`) as Array<Record<string, unknown>>;
    return rows.map((row) => todoFromRow(row));
  }

  get(workspaceId: string, todoId: string): WorkspaceTodo | null {
    const row = this.database.prepare(`SELECT id, workspace_id AS workspaceId, title, description, status,
      created_by_agent_id AS createdByAgentId, updated_by_agent_id AS updatedByAgentId,
      created_at AS createdAt, updated_at AS updatedAt FROM workspace_todos WHERE workspace_id = ? AND id = ?`)
      .get(workspaceId, todoId) as Record<string, unknown> | undefined;
    return row ? todoFromRow(row) : null;
  }

  update(input: { workspaceId: string; todoId: string; actorId: string; title?: string; description?: string; status?: WorkspaceTodoStatus }): WorkspaceTodo {
    let updated: WorkspaceTodo | null = null;
    const now = Date.now();
    this.withTransaction(() => {
      const existing = this.get(input.workspaceId, input.todoId);
      if (!existing) throw new Error("Todo was not found in this workspace.");
      updated = {
        ...existing,
        ...(input.title === undefined ? {} : { title: input.title }),
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.status === undefined ? {} : { status: input.status }),
        updatedByAgentId: input.actorId,
        updatedAt: now
      };
      this.database.prepare("UPDATE workspace_todos SET title = ?, description = ?, status = ?, updated_by_agent_id = ?, updated_at = ? WHERE workspace_id = ? AND id = ?")
        .run(updated.title, updated.description, updated.status, updated.updatedByAgentId, updated.updatedAt, input.workspaceId, input.todoId);
      this.writeAudit(updated, "updated", input.actorId, now);
    });
    if (!updated) throw new Error("Todo update did not complete.");
    return updated;
  }

  delete(workspaceId: string, todoId: string, actorId: string): WorkspaceTodo {
    let deleted: WorkspaceTodo | null = null;
    const now = Date.now();
    this.withTransaction(() => {
      deleted = this.get(workspaceId, todoId);
      if (!deleted) throw new Error("Todo was not found in this workspace.");
      this.writeAudit(deleted, "deleted", actorId, now);
      this.database.prepare("DELETE FROM workspace_todos WHERE workspace_id = ? AND id = ?").run(workspaceId, todoId);
    });
    if (!deleted) throw new Error("Todo delete did not complete.");
    return deleted;
  }

  private writeAudit(todo: WorkspaceTodo, operation: string, actorId: string, at: number): void {
    this.database.prepare("INSERT INTO workspace_todo_audit (event_id, workspace_id, todo_id, operation, actor_agent_id, at, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), todo.workspaceId, todo.id, operation, actorId, at, JSON.stringify(todo));
  }

  private withTransaction(action: () => void): void {
    this.database.exec("BEGIN IMMEDIATE");
    try { action(); this.database.exec("COMMIT"); }
    catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

function todoFromRow(row: Record<string, unknown>): WorkspaceTodo {
  const status = row.status === "done" || row.status === "in_progress" ? row.status : "open";
  return {
    id: String(row.id), workspaceId: String(row.workspaceId), title: String(row.title), description: String(row.description ?? ""),
    status: status as WorkspaceTodoStatus, createdByAgentId: String(row.createdByAgentId), updatedByAgentId: String(row.updatedByAgentId),
    createdAt: Number(row.createdAt), updatedAt: Number(row.updatedAt)
  };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
