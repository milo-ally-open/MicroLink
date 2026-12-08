---
name: MicroLink Remote
description: Safely inspect and operate remote workspace folders over configured SSH connections while respecting linked-path boundaries and Agent permissions.
microlink-mcp-group: microlink-remote
---

# MicroLink Remote

Use this Skill when the requested work concerns files or commands on a remote SSH host linked to the current MicroLink workspace. Remote tools are scoped by the authenticated workspace and connection. They are not general-purpose access to arbitrary hosts or directories.

## Before using remote tools

1. Confirm that the current workspace context identifies the remote folder and connection ID. Use the exact saved connection ID and absolute POSIX path supplied by MicroLink; do not infer a host alias or convert a local Windows path.
2. Confirm that the operation fits the user's request. Prefer listing and reading before writing. Avoid broad recursive operations when a targeted path will do.
3. Respect the current Agent's permission mode and read-only folder settings. MicroLink enforces these rules on the application side; an MCP tool being visible does not override them.
4. Keep secrets out of chat, command strings, and tool output. Do not read credential files, private keys, tokens, or unrelated personal data unless the user explicitly requests a narrowly scoped inspection and it is permitted.

## Browse and inspect

- Call `workspace_remote_list_directory` with the linked connection ID and directory path to discover entries.
- Use `workspace_remote_read_file` for a specific text file within the linked tree. Read only what is needed. For binary or unsupported files, report the limitation instead of attempting unsafe decoding.
- If a path is rejected as unlinked, do not try alternate spellings, parent traversal, symlinks, or another connection to bypass the boundary. Ask the user to associate the intended directory through workspace settings.

## Write files

- Call `workspace_remote_write_file` only for an explicitly requested or task-authorized file update inside the linked remote folder.
- Check existing content first when practical. Preserve unrelated data and explain whether the operation replaces the file contents.
- Read-only Agent mode or a read-only linked subtree blocks writes. Do not retry through `workspace_remote_exec` or another route to evade the restriction.
- Re-read the affected file after writing when the task requires confirmation, and report its exact path and result.

## Run commands

- Call `workspace_remote_exec` with the linked connection ID, an absolute linked working directory, and a narrowly scoped command.
- Read-only mode forbids remote commands. In workspace-write mode, each command requests approval through MicroLink's existing permission flow; wait for the user's decision before assuming it will run. Full-access modes may execute automatically, but still require clear task authorization and a command scoped to the request.
- Inspect the exit code, stdout, and stderr. A successful SSH connection does not mean the command succeeded.
- Avoid destructive commands, privilege escalation, background daemons, credential changes, or commands that operate outside the linked root unless explicitly authorized and permitted.

## Failure handling

- On connection, timeout, permission, or path errors, report the concrete tool error and stop repeating the same request unchanged.
- Do not switch to local filesystem tools for a remote path. Do not claim a remote file changed unless the write tool returned successfully and any required verification passed.
- If the required folder is not associated, ask the user to add it with the remote folder picker. If the SSH connection needs repair, ask them to test or edit the saved host configuration.

## MCP tool guide

Read [the Remote MCP tool guide](./mcp-tools.md) for exact input fields and result shapes. Available tools are `workspace_remote_list_directory`, `workspace_remote_read_file`, `workspace_remote_write_file`, and `workspace_remote_exec`.

If this Harness does not show one of those tools, use the always-available **MicroLink Search MCP**. It is a separate MCP server with one tool, `search`: first call it with `query` to find the currently enabled tool and read its `input_schema`; then call `search` again with that exact `tool_name` and its `arguments`. This supports Harnesses that keep an older tool list after a Skill is selected. The Search MCP only exposes tools enabled for this Agent's current Skill.
