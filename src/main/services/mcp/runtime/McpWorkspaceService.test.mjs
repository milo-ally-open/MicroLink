import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { SqliteDatabase } from "../../../infrastructure/SqliteDatabase.ts";
import { ApplicationEventBus } from "../../../../core/application/events/ApplicationEventBus.ts";
import { WorkspaceTodoApplicationService } from "../../../../core/application/workspace/WorkspaceTodoApplicationService.ts";
import { SqliteWorkspaceTodoRepository } from "../../../infrastructure/SqliteWorkspaceTodoRepository.ts";
import { applyWorkspaceMcpOperation } from "../../../../renderer/src/model.ts";
import { McpCommunicationService } from "../groups/plan/McpCommunicationService.ts";
import { McpQuestionService } from "../groups/plan/McpQuestionService.ts";
import { UserQuestionApplicationService } from "../../../../core/application/communication/UserQuestionApplicationService.ts";
import { McpWorkspaceService, WORKSPACE_MCP_TOOLS } from "./McpWorkspaceService.ts";

async function fixture() {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-workspace-mcp-"));
  const database = new SqliteDatabase(userData);
  const events = [];
  const applicationEvents = new ApplicationEventBus();
  applicationEvents.subscribe((event) => events.push(event));
  const todos = new WorkspaceTodoApplicationService(new SqliteWorkspaceTodoRepository(database), applicationEvents);
  const workspaceService = new McpWorkspaceService(todos, (event) => events.push(event));
  const clients = [];
  const connect = async (roomId, workspaceId, agentId = "codex") => {
    const server = new McpServer({ name: "vibestudio-workspace-test", version: "1.0.0" });
    const context = {
      roomId, workspaceId, agentId
    };
    workspaceService.registerTools(server, context, WORKSPACE_MCP_TOOLS);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "workspace-mcp-test-client", version: "1.0.0" });
    await client.connect(clientTransport);
    clients.push({ client, server });
    return client;
  };
  return {
    database, events, connect,
    async close() {
      await Promise.all(clients.map(async ({ client, server }) => { await client.close(); await server.close(); }));
      database.close();
      await rm(userData, { recursive: true, force: true });
    }
  };
}

function toolData(response) {
  const text = response.content?.find((item) => item.type === "text")?.text;
  return text ? JSON.parse(text) : null;
}

test("workspace todos complete the CRUD and status lifecycle, shared only inside one workspace", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const firstChat = await f.connect("room-one", "workspace-one");
  const secondChat = await f.connect("room-two", "workspace-one");
  const otherWorkspace = await f.connect("room-three", "workspace-two");

  const created = toolData(await firstChat.callTool({ name: "workspace_todo_create", arguments: { title: "Review report", description: "Check the final figures" } })).todo;
  assert.equal(created.status, "open");
  assert.equal(created.createdByAgentId, "codex");
  assert.deepEqual(toolData(await secondChat.callTool({ name: "workspace_todo_list", arguments: {} })).todos.map((todo) => todo.id), [created.id]);
  assert.deepEqual(toolData(await otherWorkspace.callTool({ name: "workspace_todo_list", arguments: {} })).todos, []);

  const updated = toolData(await secondChat.callTool({ name: "workspace_todo_update", arguments: { todo_id: created.id, title: "Review final report", status: "in_progress" } })).todo;
  assert.equal(updated.title, "Review final report");
  assert.equal(updated.status, "open", "Plan updates may not change execution status");
  assert.equal(updated.createdAt, created.createdAt);
  assert.ok(updated.updatedAt >= created.updatedAt);
  const claimed = toolData(await firstChat.callTool({ name: "workspace_todo_claim_next", arguments: {} })).todo;
  assert.equal(claimed.status, "in_progress");
  assert.equal(claimed.claimedByAgentId, "codex");
  assert.equal(toolData(await firstChat.callTool({ name: "workspace_todo_complete", arguments: { todo_id: created.id } })).todo.status, "done");
  assert.equal(toolData(await secondChat.callTool({ name: "workspace_todo_reopen", arguments: { todo_id: created.id } })).todo.status, "open");
  assert.equal(toolData(await firstChat.callTool({ name: "workspace_todo_delete", arguments: { todo_id: created.id } })).deletedTodo.id, created.id);
  assert.deepEqual(toolData(await secondChat.callTool({ name: "workspace_todo_list", arguments: {} })).todos, []);

  const operation = f.events.filter((event) => event.type === "workspace_mcp_operation" && event.toolId === "workspace_todo_create");
  assert.equal(operation.length, 2);
  assert.deepEqual(operation.map((event) => event.status), ["running", "succeeded"]);
  assert.ok(operation.every((event) => !("presentation" in event)));
  assert.equal(operation[0].operationId, operation[1].operationId);
  assert.equal(operation[0].roomId, "room-one");
  assert.equal(operation[1].workspaceId, "workspace-one");
});

test("Execute todo claims are exclusive to the claiming Agent", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const planner = await f.connect("plan-room", "workspace-claims", "planner");
  const executor = await f.connect("execute-room", "workspace-claims", "executor");
  const created = toolData(await planner.callTool({ name: "workspace_todo_create", arguments: { title: "Implement the plan" } })).todo;
  const claimed = toolData(await executor.callTool({ name: "workspace_todo_claim_next", arguments: {} })).todo;
  assert.equal(claimed.id, created.id);
  assert.equal(claimed.claimedByAgentId, "executor");
  assert.equal((await planner.callTool({ name: "workspace_todo_complete", arguments: { todo_id: created.id } })).isError, true);
  const released = await executor.callTool({ name: "workspace_todo_release", arguments: { todo_id: created.id } });
  assert.notEqual(released.isError, true);
  assert.equal(toolData(await planner.callTool({ name: "workspace_todo_get", arguments: { todo_id: created.id } })).todo.status, "open");
});

test("concurrent workspace calls have distinct correlated operation IDs and failures update their original operation", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const left = await f.connect("room-left", "workspace-left");
  const right = await f.connect("room-right", "workspace-right");
  await Promise.all([
    left.callTool({ name: "workspace_todo_create", arguments: { title: "Left task" } }),
    right.callTool({ name: "workspace_todo_create", arguments: { title: "Right task" } })
  ]);
  const creates = f.events.filter((event) => event.type === "workspace_mcp_operation" && event.toolId === "workspace_todo_create" && event.status === "running");
  assert.equal(new Set(creates.map((event) => event.operationId)).size, 2);
  assert.deepEqual(new Set(creates.map((event) => `${event.workspaceId}:${event.roomId}`)), new Set(["workspace-left:room-left", "workspace-right:room-right"]));

  const failure = await left.callTool({ name: "workspace_todo_get", arguments: { todo_id: "missing-task" } });
  assert.equal(failure.isError, true);
  const failedEvents = f.events.filter((event) => event.type === "workspace_mcp_operation" && event.toolId === "workspace_todo_get");
  assert.deepEqual(failedEvents.map((event) => event.status), ["running", "failed"]);
  assert.equal(failedEvents[0].operationId, failedEvents[1].operationId);
  assert.match(failedEvents[1].error, /not found/i);
});

test("workspace operation messages update in place and are isolated by chat and workspace", () => {
  const baseTime = 100;
  const conversations = [
    { id: "room-a", workspaceId: "workspace-a", title: "A", createdAt: 1, updatedAt: 1, agentIds: [], messages: [] },
    { id: "room-b", workspaceId: "workspace-a", title: "B", createdAt: 1, updatedAt: 1, agentIds: [], messages: [] },
    { id: "room-a", workspaceId: "workspace-b", title: "Wrong workspace", createdAt: 1, updatedAt: 1, agentIds: [], messages: [] }
  ];
  const event = { type: "workspace_mcp_operation", operationId: "op-1", workspaceId: "workspace-a", roomId: "room-a", agentId: "codex", toolId: "workspace_todo_create", inputSummary: "{}", status: "running", startedAt: baseTime, updatedAt: baseTime };
  const started = applyWorkspaceMcpOperation(conversations, event);
  assert.equal(started[0].messages.length, 1);
  assert.equal(started[1].messages.length, 0);
  assert.equal(started[2].messages.length, 0);
  const completed = applyWorkspaceMcpOperation(started, { ...event, status: "succeeded", updatedAt: 125, resultSummary: "Created" });
  assert.equal(completed[0].messages.length, 1);
  assert.equal(completed[0].messages[0].createdAt, baseTime);
  assert.equal(completed[0].messages[0].workspaceMcp.status, "succeeded");
  assert.equal(completed[0].updatedAt, 125);
  const failed = applyWorkspaceMcpOperation(completed, { ...event, status: "failed", updatedAt: 150, error: "permission denied" });
  assert.equal(failed[0].messages.length, 1);
  assert.equal(failed[0].messages[0].workspaceMcp.status, "failed");
  assert.equal(failed[0].messages[0].workspaceMcp.error, "permission denied");
});

test("all workspace MCP tools share one registration while user questions keep their waiting-card flow", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-workspace-mcp-compat-"));
  const database = new SqliteDatabase(userData);
  const events = [];
  const applicationEvents = new ApplicationEventBus();
  applicationEvents.subscribe((event) => events.push(event));
  const todos = new WorkspaceTodoApplicationService(new SqliteWorkspaceTodoRepository(database), applicationEvents);
  const operations = new McpWorkspaceService(todos, (event) => events.push(event));
  const userQuestions = new UserQuestionApplicationService((event) => events.push(event));
  const questions = new McpQuestionService((input) => userQuestions.ask(input));
  const communication = new McpCommunicationService({
    listAgents: () => [{ id: "deepseek", name: "Reviewer", status: "online" }],
    sendMessage: async (_roomId, _sourceAgentId, targetAgentId) => ({ targetAgentId, messageId: "message-1" })
  });
  const context = {
    roomId: "shared-room", workspaceId: "shared-workspace", agentId: "codex"
  };
  const server = new McpServer({ name: "workspace-mcp-compat-test", version: "1.0.0" });
  communication.registerTools(server, context, WORKSPACE_MCP_TOOLS, operations);
  operations.registerTools(server, context, WORKSPACE_MCP_TOOLS);
  questions.registerTool(server, context.roomId, context.agentId, WORKSPACE_MCP_TOOLS.includes("ask_user_question"));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "workspace-mcp-compat-test-client", version: "1.0.0" });
  await client.connect(clientTransport);
  t.after(async () => {
    userQuestions.dispose();
    await client.close();
    await server.close();
    database.close();
    await rm(userData, { recursive: true, force: true });
  });

  const listed = await client.listTools();
  assert.ok(listed.tools.some((tool) => tool.name === "workspace_todo_create"));
  assert.ok(listed.tools.some((tool) => tool.name === "send_message"));
  assert.ok(listed.tools.some((tool) => tool.name === "ask_user_question"));
  assert.deepEqual(new Set(listed.tools.map((tool) => tool.name)), new Set(WORKSPACE_MCP_TOOLS.filter((toolId) => !toolId.startsWith("vibestudio_plugin_"))));
  const agents = await client.callTool({ name: "list_agents", arguments: {} });
  assert.equal(toolData(agents)[0].id, "deepseek");
  const sent = await client.callTool({ name: "send_message", arguments: { target_agent_id: "deepseek", message: "Please review" } });
  assert.equal(toolData(sent).status, "queued");

  const questionCall = client.callTool({ name: "ask_user_question", arguments: { question: "Should I continue?", options: [{ label: "Yes" }] } });
  await new Promise((resolve) => setImmediate(resolve));
  const question = events.find((event) => event.type === "question_request");
  assert.ok(question);
  userQuestions.answer(question.questionId, "accept", "Yes");
  const answer = await questionCall;
  assert.match(answer.content[0].text, /Yes/);
  assert.equal(events.some((event) => event.type === "workspace_mcp_operation" && event.toolId === "ask_user_question"), false);

  for (const toolId of ["list_agents", "send_message"]) {
    const lifecycle = events.filter((event) => event.type === "workspace_mcp_operation" && event.toolId === toolId);
    assert.deepEqual(lifecycle.map((event) => event.status), ["running", "succeeded"]);
    assert.equal(lifecycle[0].operationId, lifecycle[1].operationId);
    assert.ok(lifecycle.every((event) => !("presentation" in event)));
  }
});

test("workspace todo data survives an application database reopen", async (t) => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-workspace-mcp-reopen-"));
  const first = new SqliteDatabase(userData);
  const firstTodos = new SqliteWorkspaceTodoRepository(first);
  const todo = firstTodos.create({ workspaceId: "persistent-workspace", title: "Persist me", description: "", actorId: "codex" });
  const operation = { id: "workspace-mcp:persisted", kind: "workspace_mcp", createdAt: 10, workspaceMcp: { operationId: "persisted", workspaceId: "persistent-workspace", roomId: "persistent-room", status: "succeeded" } };
  first.saveAppData({
    workspaces: [{ id: "persistent-workspace", name: "Persistent", description: "", folders: [], createdAt: 1, updatedAt: 1 }],
    conversations: [{ id: "persistent-room", workspaceId: "persistent-workspace", title: "Persisted room", createdAt: 1, updatedAt: 10, agentIds: ["codex"], messages: [operation] }],
    userProfile: { name: "User", avatar: "" }, language: "en"
  });
  first.close();
  const reopened = new SqliteDatabase(userData);
  try {
    assert.equal(new SqliteWorkspaceTodoRepository(reopened).get("persistent-workspace", todo.id).title, "Persist me");
    const data = reopened.loadAppData();
    assert.equal(data.conversations[0].messages[0].workspaceMcp.operationId, "persisted");
  } finally {
    reopened.close();
    await rm(userData, { recursive: true, force: true });
  }
});
