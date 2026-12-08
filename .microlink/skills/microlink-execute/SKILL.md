---
name: MicroLink Execute
description: Claim and execute one shared workspace todo at a time, then complete or release it.
microlink-mcp-group: microlink-execute
---

Use MicroLink Execute to perform planned workspace todos one at a time. First call `workspace_todo_claim_next`; it returns the oldest open todo, or resumes this Agent's existing unfinished claim. If no todo is available, report that and stop. Work only on the returned item. When finished, call `workspace_todo_complete`. If blocked or unable to continue, call `workspace_todo_release` so another Agent can claim the item. Read [the Execute MCP tool guide](./mcp-tools.md) for tool behavior.
