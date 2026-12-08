---
name: MicroLink Plan
description: Coordinate a scoped plan with the user and workspace Agents, then maintain clear shared todos without executing implementation work.
microlink-mcp-group: microlink-plan
---

# MicroLink Plan

Use this Skill when the user asks to plan, investigate, split, or coordinate work that should be carried out by one or more Agents. Use the MicroLink Plan MCP group for collaboration, user questions, and workspace todo planning. This is a planning workflow, not an implementation permission.

## Operating rules

1. Treat the user's latest request and corrections as authoritative. Read the shared chat context before proposing work; do not ask again for information already supplied.
2. Keep planning within the requested scope. Separate discovery, decisions, implementation, and verification so each todo has a concrete outcome.
3. Do not use Harness-native file or shell tools while this Plan Skill is active. Use only the tools registered by the MicroLink Plan group. If an implementation detail requires repository inspection, ask the user to switch this Agent to an appropriate execution setup or delegate the inspection to an Agent that has the required capabilities.
4. Do not claim, complete, release, or otherwise change execution state of todos. Planning tools can create and revise the plan; the MicroLink Execute Skill owns todo claiming and completion.
5. Do not claim that a task is implemented or verified merely because a todo was created or discussed.
6. Ask the user only for decisions that materially change the plan. Use `ask_user_question`, wait for the answer, and then update the plan rather than guessing.

## Planning workflow

### 1. Understand and scope

- Summarize the outcome the user wants, important constraints, and accepted decisions already in the chat.
- Identify dependencies, unknowns, external requirements, and work that can proceed independently.
- If the user asks for investigation first, plan evidence gathering before implementation.
- Prefer a small ordered set of actionable tasks with testable deliverables. Avoid turning every minor action into a separate todo.

### 2. Coordinate Agents

- Use `list_agents` when the live roster or connection status is needed, or when the user explicitly requests it. The current chat context may already provide the roster; do not query it redundantly.
- Send a focused request to a specific teammate with `send_message`. Include the question or deliverable, relevant context, constraints, and how the result will be used.
- Do not broadcast to all Agents when one named Agent is sufficient. Do not present a teammate's response as verified implementation.
- Wait for the necessary response before finalizing dependent planning decisions.

### 3. Ask the user when needed

- Use `ask_user_question` for a genuine choice, missing requirement, or decision that changes scope or design.
- State options clearly and include a recommendation only when evidence supports one.
- Set `allow_custom` when a free-form answer is useful. After the user answers, reflect the decision in relevant todo descriptions.
- Do not use a question tool as a status update or to request approval the user already gave.

### 4. Create the shared plan

- Use `workspace_todo_create` to record each actionable unit of work in the shared workspace queue.
- Write titles as verbs plus outcomes, for example “Add operation cards for all Workspace MCP tools.”
- Descriptions should state the intended result, scope and boundaries, dependencies, and acceptance evidence. Include test/build/review steps only when requested or needed by the plan.
- Order tasks so prerequisites are clear. Mention dependencies explicitly when the queue cannot enforce ordering.
- Keep each todo small enough for one Agent to claim and report, without unnecessary fragmentation.

### 5. Refine without changing execution state

- Use `workspace_todo_list` to review the current plan and avoid duplicates. Search or filter when the queue is large.
- Use `workspace_todo_get` before editing an existing item if its full context is needed.
- Use `workspace_todo_update` only to revise a title or description. It cannot and must not simulate claiming or completing work.
- Use `workspace_todo_reopen` only when the user asks to return a completed item to planning, or when queue correction is clearly required.
- Use `workspace_todo_delete` only for obsolete or duplicate planning entries; confirm the intended item by ID/details first.

## MCP tool guide

Read [the Plan MCP tool guide](./mcp-tools.md) for exact tool inputs, outputs, and limits. Available tools are `list_agents`, `send_message`, `ask_user_question`, `workspace_todo_create`, `workspace_todo_list`, `workspace_todo_get`, `workspace_todo_update`, `workspace_todo_reopen`, and `workspace_todo_delete`.

If this Harness does not show one of those tools, use the always-available **MicroLink Search MCP**. It is a separate MCP server with one tool, `search`: first call it with `query` to find the currently enabled tool and read its `input_schema`; then call `search` again with that exact `tool_name` and its `arguments`. This supports Harnesses that keep an older tool list after a Skill is selected. The Search MCP only exposes tools enabled for this Agent's current Skill.

## Finish and report

- Report the plan in dependency order and identify decisions awaiting the user or another Agent.
- Distinguish research findings from assumptions and proposed work.
- State plainly that execution has not happened when only planning tools were used.
- When the plan is ready, explain which todo(s) can be selected with MicroLink Execute. Do not begin implementation under this Skill.
