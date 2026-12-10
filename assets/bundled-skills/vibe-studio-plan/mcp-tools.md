# Vibe Studio Plan MCP tools

This group is exposed only when the user selects **Vibe Studio Plan** for the Agent.

- `list_agents`: inspect Agents assigned to this chat.
- `send_message`: send a directed collaboration message to one Agent.
- `ask_user_question`: ask the user and wait for a response.
- `workspace_todo_create`: add a shared workspace todo.
- `workspace_todo_list`: search/filter shared todos.
- `workspace_todo_get`: read one todo.
- `workspace_todo_update`: edit title or description only; it cannot change execution status.
- `workspace_todo_reopen`: return a completed todo to the open queue.
- `workspace_todo_delete`: delete a todo.

Plan Agents cannot claim, complete, or release execution work. Select **Vibe Studio Execute** to work on one todo at a time.
