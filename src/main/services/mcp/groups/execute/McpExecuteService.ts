import type { McpServer } from "@modelcontextprotocol/server";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";
import type { WorkspaceMcpContext } from "../../runtime/McpWorkspaceService.ts";
import { McpWorkspaceService } from "../../runtime/McpWorkspaceService.ts";

const EXECUTE_TODO_TOOLS = ["workspace_todo_claim_next", "workspace_todo_complete", "workspace_todo_release"] as const;

/** Registers only the execution-queue tools assigned to the Execute group. */
export class McpExecuteService {
  constructor(private readonly operations: McpWorkspaceService) {}
  registerTools(server: McpServer, context: WorkspaceMcpContext): Map<string, RegisteredMcpTool> {
    return this.operations.registerTools(server, context, [], EXECUTE_TODO_TOOLS);
  }
}
