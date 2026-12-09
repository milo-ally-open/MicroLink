import type { McpServer } from "@modelcontextprotocol/server";
import type { RegisteredMcpTool } from "../../runtime/RegisteredMcpTool.ts";
import type { WorkspaceMcpContext } from "../../runtime/McpWorkspaceService.ts";
import { McpWorkspaceService } from "../../runtime/McpWorkspaceService.ts";

const REMOTE_TOOLS = ["workspace_remote_list_directory", "workspace_remote_read_file", "workspace_remote_write_file", "workspace_remote_exec"] as const;

/** Registers the linked-SSH remote-control tool group. */
export class McpRemoteService {
  constructor(private readonly operations: McpWorkspaceService) {}
  registerTools(server: McpServer, context: WorkspaceMcpContext): Map<string, RegisteredMcpTool> {
    return this.operations.registerTools(server, context, [], REMOTE_TOOLS);
  }
}
