import type { McpServer } from "@modelcontextprotocol/server";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";
import type { WorkspaceMcpContext } from "../../runtime/McpWorkspaceService.ts";
import { McpWorkspaceService } from "../../runtime/McpWorkspaceService.ts";

const PLAN_TODO_TOOLS = ["workspace_todo_create", "workspace_todo_list", "workspace_todo_get", "workspace_todo_update", "workspace_todo_reopen", "workspace_todo_delete"] as const;

/** Registers the planning and shared-todo planning subset of the Plan group. */
export class McpPlanService {
  constructor(private readonly operations: McpWorkspaceService) {}
  registerTools(server: McpServer, context: WorkspaceMcpContext): Map<string, RegisteredMcpTool> {
    return this.operations.registerTools(server, context, [], PLAN_TODO_TOOLS);
  }
}
