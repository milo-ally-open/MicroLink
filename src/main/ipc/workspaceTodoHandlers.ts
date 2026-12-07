import { ipcMain } from "electron";
import { IPC } from "../../shared/ipc";
import type { WorkspaceTodoApplicationService } from "../../core/application/workspace/WorkspaceTodoApplicationService";
import { requireText, requireWorkspaceId } from "./validate";
import type { IpcContract } from "../../shared/ipc";

function registerHandler<K extends keyof IpcContract>(
  channel: K,
  handler: (...args: IpcContract[K]["args"]) => IpcContract[K]["result"] | Promise<IpcContract[K]["result"]>
): void {
  ipcMain.handle(channel, (_event, ...args) => handler(...args as IpcContract[K]["args"]));
}

/** Renderer-facing IPC adapter for workspace-scoped todo use cases. */
export function registerWorkspaceTodoIpcHandlers(todos: WorkspaceTodoApplicationService): void {
  registerHandler(IPC.workspaceTodosList, (workspaceId) =>
    todos.list(requireWorkspaceId(workspaceId, "Invalid workspace task list request."))
  );
  registerHandler(IPC.workspaceTodoCreate, (workspaceId, title, description) => {
    const taskTitle = requireText(title, "Invalid workspace task title.").trim();
    const taskDescription = description === undefined ? "" : requireText(description, "Invalid workspace task description.");
    if (!taskTitle || taskTitle.length > 200 || taskDescription.length > 5000) throw new Error("Invalid workspace task fields.");
    return todos.create({ workspaceId: requireWorkspaceId(workspaceId, "Invalid workspace task creation request."), title: taskTitle, description: taskDescription, actorId: "local-user" });
  });
  registerHandler(IPC.workspaceTodoUpdate, (workspaceId, todoId, patch) => {
    const id = requireText(todoId, "Invalid workspace task ID.");
    if (!id || id.length > 80 || !patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Invalid workspace task update request.");
    const value = patch as Record<string, unknown>;
    const update: { title?: string; description?: string; status?: "open" | "in_progress" | "done" } = {};
    if (value.title !== undefined) {
      const title = requireText(value.title, "Invalid workspace task title.").trim();
      if (!title || title.length > 200) throw new Error("Invalid workspace task title.");
      update.title = title;
    }
    if (value.description !== undefined) {
      const description = requireText(value.description, "Invalid workspace task description.");
      if (description.length > 5000) throw new Error("Invalid workspace task description.");
      update.description = description;
    }
    if (value.status !== undefined) {
      if (value.status !== "open" && value.status !== "in_progress" && value.status !== "done") throw new Error("Invalid workspace task status.");
      update.status = value.status;
    }
    if (!Object.keys(update).length) throw new Error("Provide a workspace task field to update.");
    return todos.update({ workspaceId: requireWorkspaceId(workspaceId, "Invalid workspace task update request."), todoId: id, actorId: "local-user", ...update });
  });
  registerHandler(IPC.workspaceTodoDelete, (workspaceId, todoId) => {
    const id = requireText(todoId, "Invalid workspace task ID.");
    if (!id || id.length > 80) throw new Error("Invalid workspace task ID.");
    return todos.delete(requireWorkspaceId(workspaceId, "Invalid workspace task deletion request."), id, "local-user");
  });
}
