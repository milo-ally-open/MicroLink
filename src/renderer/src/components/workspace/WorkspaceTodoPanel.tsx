import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Circle, LoaderCircle, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import type { WorkspaceTodo, WorkspaceTodoStatus } from "@shared/contracts/workspace";
import { useI18n } from "../../i18n";

interface Props {
  workspaceId: string | null;
  revision: number;
  onToast: (message: string) => void;
}

type Filter = "active" | "all" | "done";

export function WorkspaceTodoPanel({ workspaceId, revision, onToast }: Props) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<{ workspaceId: string | null; todos: WorkspaceTodo[] }>({ workspaceId: null, todos: [] });
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>("active");
  const [adding, setAdding] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [busyId, setBusyId] = useState("");
  const requestId = useRef(0);
  const todos = snapshot.workspaceId === workspaceId ? snapshot.todos : [];

  useEffect(() => {
    const currentRequest = ++requestId.current;
    if (!workspaceId) {
      setSnapshot({ workspaceId: null, todos: [] });
      setLoading(false);
      return;
    }
    setLoading(true);
    void window.microlink.listWorkspaceTodos(workspaceId).then((items) => {
      if (requestId.current === currentRequest) setSnapshot({ workspaceId, todos: items });
    }).catch((error) => {
      if (requestId.current === currentRequest) onToast(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      if (requestId.current === currentRequest) setLoading(false);
    });
    return () => { requestId.current += 1; };
  }, [workspaceId, revision]);

  const counts = useMemo(() => ({
    active: todos.filter((todo) => todo.status !== "done").length,
    done: todos.filter((todo) => todo.status === "done").length
  }), [todos]);
  const visibleTodos = useMemo(() => todos.filter((todo) => filter === "all" || (filter === "done" ? todo.status === "done" : todo.status !== "done")), [filter, todos]);

  const createTodo = async () => {
    const id = workspaceId;
    const title = draftTitle.trim();
    if (!id || !title || busyId) return;
    setBusyId("new");
    try {
      const created = await window.microlink.createWorkspaceTodo(id, title, draftDescription.trim());
      if (workspaceId === id) setSnapshot((current) => current.workspaceId === id ? { ...current, todos: [created, ...current.todos] } : current);
      setDraftTitle(""); setDraftDescription(""); setAdding(false);
    } catch (error) { onToast(error instanceof Error ? error.message : String(error)); }
    finally { setBusyId(""); }
  };

  const updateStatus = async (todo: WorkspaceTodo, status: WorkspaceTodoStatus) => {
    const id = workspaceId;
    if (!id || todo.workspaceId !== id || busyId) return;
    setBusyId(todo.id);
    try {
      const updated = await window.microlink.updateWorkspaceTodo(id, todo.id, { status });
      if (workspaceId === id) setSnapshot((current) => current.workspaceId === id ? { ...current, todos: current.todos.map((item) => item.id === updated.id ? updated : item) } : current);
    } catch (error) { onToast(error instanceof Error ? error.message : String(error)); }
    finally { setBusyId(""); }
  };

  const saveEdit = async (todo: WorkspaceTodo) => {
    const id = workspaceId;
    const title = editTitle.trim();
    if (!id || todo.workspaceId !== id || !title || busyId) return;
    setBusyId(todo.id);
    try {
      const updated = await window.microlink.updateWorkspaceTodo(id, todo.id, { title, description: editDescription.trim() });
      if (workspaceId === id) setSnapshot((current) => current.workspaceId === id ? { ...current, todos: current.todos.map((item) => item.id === updated.id ? updated : item) } : current);
      setEditing(null);
    } catch (error) { onToast(error instanceof Error ? error.message : String(error)); }
    finally { setBusyId(""); }
  };

  const removeTodo = async (todo: WorkspaceTodo) => {
    const id = workspaceId;
    if (!id || todo.workspaceId !== id || busyId) return;
    setBusyId(todo.id);
    try {
      await window.microlink.deleteWorkspaceTodo(id, todo.id);
      if (workspaceId === id) setSnapshot((current) => current.workspaceId === id ? { ...current, todos: current.todos.filter((item) => item.id !== todo.id) } : current);
    } catch (error) { onToast(error instanceof Error ? error.message : String(error)); }
    finally { setBusyId(""); }
  };

  const beginEdit = (todo: WorkspaceTodo) => { setEditing(todo.id); setEditTitle(todo.title); setEditDescription(todo.description); };
  const nextStatus = (todo: WorkspaceTodo): WorkspaceTodoStatus => todo.status === "open" ? "in_progress" : todo.status === "in_progress" ? "done" : "open";
  const nextStatusLabel = (todo: WorkspaceTodo): string => todo.status === "open" ? t("workspaceTodoStart") : todo.status === "in_progress" ? t("workspaceTodoComplete") : t("workspaceTodoReopen");

  return (
    <section className="workspace-todo-panel" aria-label={t("workspaceTodoPanelTitle")}>
      <header className="workspace-todo-panel-heading">
        <div><span className="eyebrow">{t("workspaceTodoPanelEyebrow")}</span><h3>{t("workspaceTodoPanelTitle")}</h3></div>
        <span className="workspace-todo-count">{counts.active}</span>
        <button type="button" className="workspace-todo-add" disabled={!workspaceId} title={t("workspaceTodoAdd")} aria-label={t("workspaceTodoAdd")} onClick={() => setAdding((value) => !value)}>{adding ? <X size={14} /> : <Plus size={15} />}</button>
      </header>
      <div className="workspace-todo-filters" role="tablist" aria-label={t("workspaceTodoFilter")}>
        <button type="button" role="tab" aria-selected={filter === "active"} className={filter === "active" ? "is-active" : ""} onClick={() => setFilter("active")}>{t("workspaceTodoActive")} <small>{counts.active}</small></button>
        <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "is-active" : ""} onClick={() => setFilter("all")}>{t("workspaceTodoAll")} <small>{todos.length}</small></button>
        <button type="button" role="tab" aria-selected={filter === "done"} className={filter === "done" ? "is-active" : ""} onClick={() => setFilter("done")}>{t("workspaceTodoDone")} <small>{counts.done}</small></button>
      </div>
      {adding && <form className="workspace-todo-compose" onSubmit={(event) => { event.preventDefault(); void createTodo(); }}>
        <input autoFocus maxLength={200} value={draftTitle} placeholder={t("workspaceTodoTitlePlaceholder")} onChange={(event) => setDraftTitle(event.target.value)} />
        <textarea maxLength={5000} value={draftDescription} placeholder={t("workspaceTodoDescriptionPlaceholder")} onChange={(event) => setDraftDescription(event.target.value)} />
        <button type="submit" disabled={!draftTitle.trim() || busyId === "new"}>{busyId === "new" ? <LoaderCircle className="activity-spinner" size={13} /> : <Plus size={13} />}{t("workspaceTodoCreate")}</button>
      </form>}
      <div className="workspace-todo-list" aria-live="polite">
        {loading && !todos.length ? <div className="workspace-todo-empty"><LoaderCircle className="activity-spinner" size={14} />{t("workspaceTodoLoading")}</div>
          : visibleTodos.length ? visibleTodos.map((todo) => <article className={`workspace-todo-item is-${todo.status}${editing === todo.id ? " is-editing" : ""}`} key={`${todo.workspaceId}:${todo.id}`}>
            {editing === todo.id ? <form className="workspace-todo-edit" onSubmit={(event) => { event.preventDefault(); void saveEdit(todo); }}>
              <input autoFocus maxLength={200} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} />
              <textarea maxLength={5000} value={editDescription} onChange={(event) => setEditDescription(event.target.value)} />
              <div><button type="submit" disabled={!editTitle.trim() || busyId === todo.id}><Save size={12} />{t("workspaceTodoSave")}</button><button type="button" onClick={() => setEditing(null)}><X size={12} />{t("cancel")}</button></div>
            </form> : <>
              <button type="button" className="workspace-todo-check" aria-label={nextStatusLabel(todo)} title={nextStatusLabel(todo)} disabled={busyId === todo.id} onClick={() => void updateStatus(todo, nextStatus(todo))}>
                {busyId === todo.id ? <LoaderCircle className="activity-spinner" size={14} /> : todo.status === "done" ? <CheckCircle2 size={15} /> : todo.status === "in_progress" ? <span className="workspace-todo-progress-icon"><Circle size={15} /><i /></span> : <Circle size={15} />}
              </button>
              <div className="workspace-todo-copy"><div><b>{todo.title}</b><span className={`workspace-todo-status is-${todo.status}`}>{t(todo.status === "done" ? "workspaceTodoDone" : todo.status === "in_progress" ? "workspaceTodoInProgress" : "workspaceTodoOpen")}</span></div>
                {todo.description && <p>{todo.description}</p>}
                <small>{t("workspaceTodoUpdated", { time: new Date(todo.updatedAt).toLocaleString() })}</small>
              </div>
              <div className="workspace-todo-actions"><button type="button" title={t("workspaceTodoEdit")} aria-label={t("workspaceTodoEdit")} onClick={() => beginEdit(todo)}><Pencil size={12} /></button><button type="button" title={t("workspaceTodoDelete")} aria-label={t("workspaceTodoDelete")} onClick={() => void removeTodo(todo)}><Trash2 size={12} /></button></div>
            </>}
          </article>)
            : <div className="workspace-todo-empty">{workspaceId ? t("workspaceTodoEmpty") : t("workspaceTodoNoWorkspace")}</div>}
      </div>
    </section>
  );
}
