# Vibe Studio Execute MCP tools

This group is exposed only when the user selects **Vibe Studio Execute** for the Agent.

- `workspace_todo_claim_next`: atomically claim one open todo and return its details. Repeating the call resumes this Agent's current claim instead of claiming another item.
- `workspace_todo_complete`: complete the specified todo. The server accepts it only from the Agent that holds its active claim.
- `workspace_todo_release`: return the specified claimed todo to the open queue. The server accepts it only from the Agent that holds the claim.

The Agent identity comes from the authenticated Vibe Studio registration; callers cannot provide or impersonate another Agent ID.
