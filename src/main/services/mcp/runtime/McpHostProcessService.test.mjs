import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SqliteDatabase } from "../../../infrastructure/SqliteDatabase.ts";
import { ApplicationEventBus } from "../../../../core/application/events/ApplicationEventBus.ts";
import { WorkspaceTodoApplicationService } from "../../../../core/application/workspace/WorkspaceTodoApplicationService.ts";
import { McpToolApplicationService } from "../../../../core/application/mcp/McpToolApplicationService.ts";
import { PermissionApplicationService } from "../../../../core/application/permissions/PermissionApplicationService.ts";
import { SqliteWorkspaceTodoRepository } from "../../../infrastructure/SqliteWorkspaceTodoRepository.ts";
import { McpApplicationApiService } from "./McpApplicationApiService.ts";
import { McpHostProcessService } from "./McpHostProcessService.ts";

const hostEntry = fileURLToPath(new URL("../../../../../dist/main/mcpHost.mjs", import.meta.url));

test("disposing during MCP Host startup prevents a child process from being spawned", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "vibestudio-mcp-start-race-"));
  const entryPath = path.join(directory, "host.mjs");
  await writeFile(entryPath, 'process.stdout.write(JSON.stringify({ type: "ready", protocolVersion: 1, endpoint: "http://127.0.0.1:1" }) + "\\n"); process.stdin.resume();');
  let releaseStart;
  const startGate = new Promise((resolve) => { releaseStart = resolve; });
  let apiDisposed = false;
  const applicationApi = {
    start: async () => { await startGate; return { endpoint: "http://127.0.0.1:1", token: "test-token" }; },
    dispose: async () => { apiDisposed = true; }
  };
  const host = new McpHostProcessService({ nodeRuntime: { path: process.execPath }, entryPath, applicationApi });
  try {
    const starting = host.start();
    const stopping = host.dispose();
    releaseStart();
    await assert.rejects(starting, /disposed/i);
    await stopping;
    assert.equal(host.child, null);
    assert.equal(apiDisposed, true);
  } finally {
    await host.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

test("standalone MCP Host routes scoped tools through the authenticated application API", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-mcp-host-"));
  const database = new SqliteDatabase(userData);
  const applicationEvents = new ApplicationEventBus();
  const events = [];
  applicationEvents.subscribe((event) => events.push(event));
  const todos = new WorkspaceTodoApplicationService(new SqliteWorkspaceTodoRepository(database), applicationEvents);
  const mcpTools = new McpToolApplicationService({
    todos,
    communication: { listAgents: () => [{ id: "reviewer", name: "Reviewer", status: "online" }], sendMessage: async () => ({ messageId: "message-1" }) },
    questions: { ask: async () => "Continue", getPendingQuestions: () => [], answer: () => {}, dispose: () => {} },
    remote: null,
    permissions: new PermissionApplicationService(() => {}),
    agentPolicy: { getPermissionProfile: () => null },
    events: applicationEvents
  });
  const core = { invokeMcpTool: (...args) => mcpTools.invoke(...args) };
  let pluginTools = [];
  const api = new McpApplicationApiService(() => core, undefined, async (pluginId, toolId, input) => ({ pluginId, toolId, received: input }), async (toolId, input) => ({ managedBy: "catalog", toolId, received: input }));
  const host = new McpHostProcessService({
    nodeRuntime: { path: process.execPath, version: process.version },
    entryPath: hostEntry,
    applicationApi: api,
    getPluginTools: () => pluginTools,
    onUnexpectedExit: (contexts, exitCode) => {
      unexpectedExitContext = { contexts, exitCode };
      unexpectedExitResolver?.(unexpectedExitContext);
    }
  });
  const clients = [];
  const registrations = [];
  let unexpectedExitContext;
  let unexpectedExitResolver;

  t.after(async () => {
    for (const client of clients) await client.close().catch(() => undefined);
    for (const registration of registrations) registration.dispose();
    await host.dispose();
    assert.equal(host.getStatus().running, false, "The standalone MCP Host should stop cleanly with the application.");
    database.close();
    await rm(userData, { recursive: true, force: true });
  });

  await access(hostEntry);
  const { endpoint, token: apiToken } = await api.start();
  const unauthenticated = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ registrationToken: "x", toolId: "list_agents", input: {} })
  });
  assert.equal(unauthenticated.status, 401);

  const registered = await host.registerAgent("room-one", "workspace-one", "codex", ["workspace_todo_create", "workspace_todo_list", "vibestudio_plugin_list"], "en");
  registrations.push(registered);
  assert.equal(host.getStatus().running, true);
  assert.equal(registered.mcpServers.length, 1);
  const authorization = registered.mcpServers[0].headers.find(({ name }) => name.toLowerCase() === "authorization")?.value;
  assert.ok(authorization);

  const client = new Client({ name: "vibestudio-host-test", version: "1.0.0" });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(registered.mcpServers[0].url), { requestInit: { headers: { Authorization: authorization } } }));
  const tools = await client.listTools();
  assert.deepEqual(new Set(tools.tools.map(({ name }) => name)), new Set(["workspace_todo_create", "workspace_todo_list", "vibestudio_plugin_list"]));

  const created = JSON.parse((await client.callTool({ name: "workspace_todo_create", arguments: { title: "Review the architecture" } })).content[0].text);
  assert.equal(created.todo.workspaceId, "workspace-one");
  const listed = JSON.parse((await client.callTool({ name: "workspace_todo_list", arguments: {} })).content[0].text);
  assert.deepEqual(listed.todos.map(({ id }) => id), [created.todo.id]);
  assert.deepEqual(JSON.parse((await client.callTool({ name: "vibestudio_plugin_list", arguments: {} })).content[0].text), { managedBy: "catalog", toolId: "vibestudio_plugin_list", received: {} });
  await registered.updateTools(["workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"]);
  const executeTools = await client.listTools();
  assert.deepEqual(new Set(executeTools.tools.map(({ name }) => name)), new Set(["workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"]));
  assert.equal(events.filter(({ type, toolId, status }) => type === "WorkspaceMcpOperation" && toolId === "workspace_todo_create" && status === "running").length, 1);
  assert.equal(events.some(({ type, workspaceId }) => type === "WorkspaceTodoCreated" && workspaceId === "workspace-one"), true);

  const registrationToken = authorization.replace(/^Bearer\s+/i, "");
  const disabledTool = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ registrationToken, toolId: "workspace_todo_delete", input: { todo_id: created.todo.id } })
  });
  const rejected = await disabledTool.json();
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, "TOOL_NOT_ENABLED");
  registered.dispose();
  const staleRegistration = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ registrationToken, toolId: "workspace_todo_list", input: {} })
  });
  assert.equal(staleRegistration.status, 401);

  const crashRegistration = await host.registerAgent("room-crash", "workspace-crash", "reviewer", ["workspace_todo_list"], "en");
  registrations.push(crashRegistration);
  const crashAuthorization = crashRegistration.mcpServers[0].headers.find(({ name }) => name.toLowerCase() === "authorization")?.value;
  const crashToken = crashAuthorization.replace(/^Bearer\s+/i, "");
  const child = host.child;
  assert.ok(child?.pid, "The MCP Host should expose a live child process while registered.");
  const exited = new Promise((resolve) => { unexpectedExitResolver = resolve; });
  assert.equal(child.kill("SIGKILL"), true);
  await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error("MCP Host crash recovery timed out.")), 5000))]);
  assert.equal(unexpectedExitContext.exitCode, null);
  assert.deepEqual(unexpectedExitContext.contexts.map(({ roomId, workspaceId }) => ({ roomId, workspaceId })), [{ roomId: "room-crash", workspaceId: "workspace-crash" }]);

  const staleAfterCrash = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ registrationToken: crashToken, toolId: "workspace_todo_list", input: {} })
  });
  assert.equal(staleAfterCrash.status, 401, "Registrations from the crashed Host must be revoked.");

  const recovered = await host.registerAgent("room-crash", "workspace-crash", "reviewer", ["workspace_todo_list"], "en");
  registrations.push(recovered);
  const recoveredAuthorization = recovered.mcpServers[0].headers.find(({ name }) => name.toLowerCase() === "authorization")?.value;
  assert.ok(recoveredAuthorization);
  assert.notEqual(recoveredAuthorization, crashAuthorization, "Restart must issue a fresh short-lived tool credential.");
  const recoveredCall = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ registrationToken: recoveredAuthorization.replace(/^Bearer\s+/i, ""), toolId: "workspace_todo_list", input: {} })
  });
  assert.equal(recoveredCall.status, 200);
  assert.equal((await recoveredCall.json()).ok, true, "A newly registered session should work after Host recovery.");

  const recoveredClient = new Client({ name: "vibestudio-plugin-mcp-test", version: "1.0.0" }, {
    listChanged: { tools: { onChanged: (_error, tools) => { if (tools?.some(({ name }) => name === "plugin_sample_plugin__echo_tool")) pluginToolRefreshResolver?.(tools); } } }
  });
  clients.push(recoveredClient);
  await recoveredClient.connect(new StreamableHTTPClientTransport(new URL(recovered.mcpServers[0].url), { requestInit: { headers: { Authorization: recoveredAuthorization } } }));
  assert.equal(recoveredClient.getServerCapabilities()?.tools?.listChanged, true, JSON.stringify(recoveredClient.getServerCapabilities()));
  // MCP clients establish their notification SSE stream immediately after the
  // initialized notification; wait for that GET before simulating a later edit.
  await new Promise((resolve) => setTimeout(resolve, 100));
  let pluginToolRefreshResolver;
  const pluginToolRefresh = new Promise((resolve) => { pluginToolRefreshResolver = resolve; });
  pluginTools = [{
    id: "echo-tool",
    pluginId: "sample-plugin",
    name: "Echo plugin input",
    description: "Return the input through the plugin runtime adapter.",
    inputSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"], additionalProperties: false }
  }];
  await host.updatePluginTools(pluginTools);
  const pluginToolName = "plugin_sample_plugin__echo_tool";
  const notifiedTools = await Promise.race([pluginToolRefresh, new Promise((_, reject) => setTimeout(() => reject(new Error("The active MCP client did not receive tools/list_changed.")), 3000))]);
  assert.equal(notifiedTools.some(({ name }) => name === pluginToolName), true, "A connected Agent MCP client must be notified as soon as plugin tools are added.");
  assert.equal((await recoveredClient.listTools()).tools.some(({ name }) => name === pluginToolName), true, "Enabled plugin MCP tools should be registered in the active session.");
  const pluginResult = JSON.parse((await recoveredClient.callTool({ name: pluginToolName, arguments: { message: "hello" } })).content[0].text);
  assert.deepEqual(pluginResult, { pluginId: "sample-plugin", toolId: "echo-tool", received: { message: "hello" } });

  // DSH disables the SDK automatic list fetch, then manually re-fetches in its
  // onChanged callback. Mirror that behavior to exercise the real client path.
  let dshToolRefreshResolver;
  const dshToolRefresh = new Promise((resolve) => { dshToolRefreshResolver = resolve; });
  let dshClient;
  dshClient = new Client({ name: "vibestudio-dsh-refresh-test", version: "1.0.0" }, {
    listChanged: { tools: { autoRefresh: false, debounceMs: 0, onChanged: (error) => {
      if (error) { dshToolRefreshResolver({ error }); return; }
      void dshClient.listTools().then(({ tools }) => dshToolRefreshResolver({ tools }), (refreshError) => dshToolRefreshResolver({ error: refreshError }));
    } } }
  });
  const dshRegistration = await host.registerAgent("room-dsh", "workspace-dsh", "deepseek", ["workspace_todo_list"], "en");
  registrations.push(dshRegistration);
  const dshAuthorization = dshRegistration.mcpServers[0].headers.find(({ name }) => name.toLowerCase() === "authorization")?.value;
  clients.push(dshClient);
  await dshClient.connect(new StreamableHTTPClientTransport(new URL(dshRegistration.mcpServers[0].url), { requestInit: { headers: { Authorization: dshAuthorization } } }));
  assert.equal(dshClient.getServerCapabilities()?.tools?.listChanged, true, "DSH only subscribes to tool list changes when the MCP server advertises that capability.");
  const dshPluginTools = [{
    id: "echo-tool",
    pluginId: "sample-plugin",
    name: "Echo plugin input",
    description: "Return the input through the plugin runtime adapter.",
    inputSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"], additionalProperties: false }
  }];
  await host.updatePluginTools(dshPluginTools);
  const { error: dshRefreshError, tools: dshToolsAfterRefresh } = await Promise.race([dshToolRefresh, new Promise((_, reject) => setTimeout(() => reject(new Error("The DSH MCP client did not re-fetch tools after tools/list_changed.")), 3000))]);
  assert.equal(dshRefreshError, undefined, dshRefreshError?.message);
  assert.equal(dshToolsAfterRefresh.some(({ name }) => name === pluginToolName), true, "The DSH client's manual onChanged refresh must discover new plugin tools in its active Agent scope.");
  const dshPluginResult = JSON.parse((await dshClient.callTool({ name: pluginToolName, arguments: { message: "from DSH" } })).content[0].text);
  assert.deepEqual(dshPluginResult, { pluginId: "sample-plugin", toolId: "echo-tool", received: { message: "from DSH" } }, "A newly discovered DSH plugin tool must be callable in the same active conversation.");
  await recovered.updateTools(["workspace_todo_list"]);
  assert.equal((await recoveredClient.listTools()).tools.some(({ name }) => name === pluginToolName), true, "A later Skill/tool-group update must not disable plugin tools registered after the ACP session started.");
  const pluginResultAfterGroupUpdate = JSON.parse((await recoveredClient.callTool({ name: pluginToolName, arguments: { message: "still live" } })).content[0].text);
  assert.deepEqual(pluginResultAfterGroupUpdate, { pluginId: "sample-plugin", toolId: "echo-tool", received: { message: "still live" } });
  pluginTools = [];
  await host.updatePluginTools(pluginTools);
  assert.equal((await recoveredClient.listTools()).tools.some(({ name }) => name === pluginToolName), false, "Disabling/removing a plugin should remove its tool from active sessions.");

  const isolated = await host.registerAgent("room-two", "workspace-two", "reviewer", ["workspace_todo_list"], "en");
  registrations.push(isolated);
  const isolatedClient = new Client({ name: "vibestudio-host-isolation-test", version: "1.0.0" });
  clients.push(isolatedClient);
  const isolatedAuth = isolated.mcpServers[0].headers.find(({ name }) => name.toLowerCase() === "authorization")?.value;
  await isolatedClient.connect(new StreamableHTTPClientTransport(new URL(isolated.mcpServers[0].url), { requestInit: { headers: { Authorization: isolatedAuth } } }));
  const otherWorkspace = JSON.parse((await isolatedClient.callTool({ name: "workspace_todo_list", arguments: {} })).content[0].text);
  assert.deepEqual(otherWorkspace.todos, []);
});
