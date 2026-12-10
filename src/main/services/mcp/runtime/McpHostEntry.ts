import { createInterface } from "node:readline";
import type { AppLanguage } from "../../../../shared/contracts/application";
import type { AgentId } from "../../../../shared/contracts/agent";
import { McpApplicationApiClient } from "./McpApplicationApiClient";
import { McpQuestionService } from "../groups/plan/McpQuestionService";
import { McpServerService } from "./McpServerService";
import { McpWorkspaceService } from "./McpWorkspaceService";
import type { WorkspaceMcpContext } from "./McpWorkspaceService";
import type { AgentToolServerRegistration } from "../../../../core/application/ports/AgentToolServerPort";
import type { PluginMcpToolDefinition } from "../../../../shared/contracts/plugins";

interface ControlMessage {
  id: string;
  command: "register" | "update-tools" | "update-plugin-tools" | "unregister" | "status" | "shutdown";
  registrationId?: string;
  roomId?: string;
  workspaceId?: string;
  agentId?: string;
  enabledTools?: string[];
  language?: AppLanguage;
  pluginTools?: PluginMcpToolDefinition[];
}

const apiEndpoint = process.env.VIBESTUDIO_MCP_APPLICATION_API_ENDPOINT;
const apiToken = process.env.VIBESTUDIO_MCP_APPLICATION_API_TOKEN;
if (!apiEndpoint || !apiToken) throw new Error("MCP Host is missing its authenticated application API configuration.");

// The parent process uses stdout as a line-delimited control channel.
for (const level of ["log", "info", "warn", "error"] as const) {
  console[level] = (...values: unknown[]) => console.error(...values);
}

const api = new McpApplicationApiClient(apiEndpoint, apiToken);
const registrations = new Map<string, AgentToolServerRegistration & { roomId: string; workspaceId: string; agentId: string }>();
const questions = new McpQuestionService(async (input, registrationToken) => api.askQuestion(registrationToken, input.roomId, input.agentId, input.question, input.options, input.allowCustom));
const workspaceTools = new McpWorkspaceService((context) => api.workspaceTodos(context.registrationToken ?? ""), () => undefined, (context) => api.workspaceRemoteControl(context.registrationToken ?? ""));
const communication = new McpServerService({
  listAgents: (roomId, sourceAgentId, registrationToken) => api.listAgents(registrationToken ?? "", roomId, sourceAgentId),
  sendMessage: (roomId, sourceAgentId, targetAgentId, message, registrationToken) => api.sendMessage(registrationToken ?? "", roomId, sourceAgentId, targetAgentId, message)
}, questions, workspaceTools, (context, pluginId, toolId, input) => api.invokePluginTool(context.registrationToken ?? "", pluginId, toolId, input), (context: WorkspaceMcpContext) => {
  const token = context.registrationToken ?? "";
  return {
    list: () => api.invokePluginCatalogTool(token, "vibestudio_plugin_list", {}),
    get: (pluginId) => api.invokePluginCatalogTool(token, "vibestudio_plugin_get", { plugin_id: pluginId }),
    create: (input) => api.invokePluginCatalogTool(token, "vibestudio_plugin_create", { plugin_id: input.id, name: input.name, description: input.description }),
    update: (input) => api.invokePluginCatalogTool(token, "vibestudio_plugin_update", { plugin_id: input.id, name: input.name, description: input.description }),
    setEnabled: (pluginId, enabled) => api.invokePluginCatalogTool(token, "vibestudio_plugin_set_enabled", { plugin_id: pluginId, enabled }),
    remove: (pluginId) => api.invokePluginCatalogTool(token, "vibestudio_plugin_remove", { plugin_id: pluginId }),
    refresh: (pluginId) => api.invokePluginCatalogTool(token, "vibestudio_plugin_refresh", { plugin_id: pluginId })
  };
});

const endpoint = await communication.start();
writeMessage({ type: "ready", protocolVersion: 1, endpoint });

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => {
  void handleLine(line);
});

async function handleLine(line: string): Promise<void> {
  let message: ControlMessage;
  try { message = JSON.parse(line) as ControlMessage; }
  catch { return; }
  try {
    switch (message.command) {
      case "register": {
        const { registrationId, roomId, workspaceId, agentId } = message;
        if (!registrationId || !validId(roomId) || !validId(workspaceId) || !validId(agentId)) throw new Error("Invalid MCP registration context.");
        const registered = await communication.registerAgent(roomId, workspaceId, agentId as AgentId, message.enabledTools ?? [], message.language ?? "en", message.pluginTools ?? []);
        const record = { ...registered, roomId, workspaceId, agentId };
        registrations.set(registrationId, record);
        reply(message.id, { registrationId, mcpServers: registered.mcpServers });
        return;
      }
      case "update-tools": {
        const registration = message.registrationId ? registrations.get(message.registrationId) : undefined;
        if (!registration) throw new Error("MCP session registration has expired.");
        const enabledTools = Array.isArray(message.enabledTools) ? message.enabledTools : [];
        await registration.updateTools?.(enabledTools);
        reply(message.id, { registrationId: message.registrationId, updated: true });
        return;
      }
      case "update-plugin-tools": {
        const registration = message.registrationId ? registrations.get(message.registrationId) : undefined;
        if (!registration) throw new Error("MCP session registration has expired.");
        await registration.updatePluginTools?.(message.pluginTools ?? []);
        reply(message.id, { registrationId: message.registrationId, updated: true });
        return;
      }
      case "unregister": {
        const registration = message.registrationId ? registrations.get(message.registrationId) : undefined;
        registration?.dispose();
        if (message.registrationId) registrations.delete(message.registrationId);
        reply(message.id, { removed: Boolean(registration) });
        return;
      }
      case "status":
        reply(message.id, { ...communication.getStatus(), registrations: [...registrations.values()].map(({ roomId, workspaceId, agentId }) => ({ roomId, workspaceId, agentId })) });
        return;
      case "shutdown":
        for (const registration of registrations.values()) registration.dispose();
        registrations.clear();
        communication.dispose();
        writeMessage({ type: "response", id: message.id, result: { shutdown: true } }, () => process.exit(0));
        return;
      default:
        throw new Error("Unknown MCP Host control command.");
    }
  } catch (error) {
    reply(message.id, undefined, error instanceof Error ? error.message : String(error));
  }
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(value);
}

function reply(id: string, result?: unknown, error?: string): void {
  writeMessage({ type: "response", id, ...(error ? { error } : { result }) });
}

function writeMessage(value: unknown, callback?: () => void): void { process.stdout.write(`${JSON.stringify(value)}\n`, callback); }

process.once("SIGTERM", () => { communication.dispose(); });
process.once("SIGINT", () => { communication.dispose(); });
