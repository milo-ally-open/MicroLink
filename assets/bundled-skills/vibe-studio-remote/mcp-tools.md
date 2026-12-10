# Vibe Studio Remote MCP tools

This group is exposed only when the user selects **Vibe Studio Remote** for the Agent.

- `workspace_remote_list_directory`: list a directory under a folder linked to this workspace.
- `workspace_remote_read_file`: read a text file under a linked remote folder.
- `workspace_remote_write_file`: write a text file, subject to Agent permissions and read-only folder rules.
- `workspace_remote_exec`: run a command from a linked directory. Read-only mode blocks commands; workspace-write requires per-command approval; full access runs automatically.

Always pass the saved connection ID and an absolute POSIX path from the current workspace context. Vibe Studio rejects paths outside linked remote folders.
