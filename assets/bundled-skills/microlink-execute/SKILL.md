---
name: MicroLink Execute
description: Claim one shared workspace todo, carry out its scoped work, and report completion or release it safely when blocked.
microlink-mcp-group: microlink-execute
---

# MicroLink Execute

Use this Skill to execute one item from the shared workspace todo queue. The Execute MCP group controls ownership and status of work. It does not itself grant filesystem, shell, remote-host, or other Harness capabilities; use only the tools available to this Agent under its current Harness and permission profile.

## Non-negotiable workflow

1. Start by calling `workspace_todo_claim_next`. Do not select an item from memory or work on an unclaimed todo.
2. If the tool reports no open todo, report that the queue has no available item and stop. Do not claim another item to stay busy.
3. Treat the returned todo as the complete scope for this turn. Read its title and description carefully, including dependencies and acceptance evidence.
4. If a requirement is unclear or a dependency is missing, ask the user or coordinate with the relevant Agent before making a consequential assumption. If work cannot proceed, release the claim.
5. Make changes only within the todo's scope and the user's authorization. Respect the Agent's configured Harness permissions, workspace boundaries, and approval prompts.
6. Verify the requested outcome using the todo's acceptance evidence. Run tests or builds only when the todo/user asks for them or they are necessary to substantiate the result.
7. Call `workspace_todo_complete` only after the work and requested verification have actually finished. Summarize what was done and any verification result in the final response.
8. If blocked, interrupted, or unable to finish, call `workspace_todo_release` for the claimed todo so another Agent can continue. State the blocker and what remains.

## Claim discipline

- Repeating `workspace_todo_claim_next` resumes this Agent's existing unfinished claim; it does not authorize taking a second item.
- Complete and release operations are checked against the authenticated Agent identity. Never impersonate another Agent or modify another Agent's claim.
- Do not use Plan-only tools to change execution state. If the todo needs replanning or scope changes, return to the user or a Plan Agent.
- If the claimed item is already completed or its description conflicts with the current user request, stop and resolve the discrepancy before changing files.

## Working and reporting

- Keep the user informed of meaningful progress on long tasks. Do not report success before state-changing work is complete.
- Preserve existing user changes and avoid unrelated refactors.
- If the task requires collaboration, use the conversation and tools actually available to this Agent; do not assume the Execute group includes messaging or remote control.
- On completion, report the todo outcome, relevant files or systems changed, and verification evidence. Mention any incomplete follow-up explicitly.

## MCP tool guide

Read [the Execute MCP tool guide](./mcp-tools.md) for exact behavior and required arguments. This group provides `workspace_todo_claim_next`, `workspace_todo_complete`, and `workspace_todo_release` only.

If this Harness does not show one of those tools, use the always-available **MicroLink Search MCP**. It is a separate MCP server with one tool, `search`: first call it with `query` to find the currently enabled tool and read its `input_schema`; then call `search` again with that exact `tool_name` and its `arguments`. This supports Harnesses that keep an older tool list after a Skill is selected. The Search MCP only exposes tools enabled for this Agent's current Skill.
