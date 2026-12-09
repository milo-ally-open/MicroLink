# MicroLink Plugin MCP tool guide

The MicroLink Plugin MCP group is available independently of Harness. Its tools operate on the current user's global plugin catalog.

- `microlink_plugin_list`: list installed packages and their enabled/runtime state.
- `microlink_plugin_get`: inspect one package manifest and current state by `plugin_id`.
- `microlink_plugin_create`: create a disabled starter package using `plugin_id`, `name`, and `description`. It creates `package.json` and `index.mjs` under the user plugin directory.
- `microlink_plugin_update`: update the installed package's display `name` and/or `description`. Edit code and other package files with the normal file tools.
- `microlink_plugin_set_enabled`: enable or disable a package. Enabling starts its Node.js entry point under the current user's permissions.
- `microlink_plugin_remove`: stop and permanently delete a user-installed package and its files.

## Recommended authoring sequence

1. List the catalog and check whether the requested ID already exists.
2. Create the package. New packages start disabled so the entry point cannot run before it has been reviewed.
3. Author `package.json`, the entry point, UI, Skills, and MCP tools with available file tools. Keep all files inside the package directory.
4. Read the changed files and check that the package manifest and entry point match the MicroLink Plugin Skill requirements.
5. Enable the package only when the user asked for it to run or the user has otherwise authorized activation. Enabling executes package code with the current user's OS permissions.
6. Confirm the resulting runtime state with `microlink_plugin_get`.

`microlink_plugin_remove` deletes user package files. Confirm the exact plugin ID and intended removal from context before calling it. Bundled packages may be reinstalled by the host and should not be treated as user-authored packages.
