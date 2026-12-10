import type { AgentCapabilitySettings, AgentPermissionProfile } from "../../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration } from "../../../../../shared/contracts/harness.ts";

/** The per-Agent settings dsh turns into its own environment. */
export interface DeepSeekEnvironmentAgent {
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}

/** dsh MCP tools the capability policy may whitelist individually. */
const DSH_MCP_RESOURCE_TOOLS = ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];

/**
 * Points dsh at the selected existing account home, mirrors the Agent's permission preset and
 * turns a custom capability selection into dsh's policy environment. `environment`
 * is mutated in place and already holds the Harness configuration.
 */
export function applyDeepSeekEnvironment(
  environment: NodeJS.ProcessEnv,
  harness: HarnessConfiguration | undefined,
  agent: DeepSeekEnvironmentAgent | undefined,
  paths: { defaultHomePath: string }
): void {
  const configured = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
  // A Harness setting wins; otherwise retain the inherited DSH_HOME resolved
  // from the user's existing DeepSeek installation.
  const inherited = Object.entries(environment).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
  environment.DSH_HOME = configured || inherited || paths.defaultHomePath;
  // dsh's own permission preset: read-only / workspace-write / danger-full-access.
  environment.DSH_PERMISSION_MODE = agent?.permission?.mode ?? "workspace-write";
  environment.VIBESTUDIO_AGENT_CAPABILITY_POLICY = capabilityPolicy(agent?.capabilities);
}

function capabilityPolicy(capabilities: AgentCapabilitySettings | undefined): string {
  if (capabilities?.mode !== "custom") return "";
  const selectedMcpTools = capabilities.mcpServers.includes("vibestudio_workspace") && capabilities.mcpServers.includes("deepseek_mcp_resources")
    ? capabilities.mcpTools.deepseek_mcp_resources ?? []
    : [];
  return JSON.stringify({
    mode: "custom",
    tools: [...capabilities.tools, ...selectedMcpTools.filter((tool) => DSH_MCP_RESOURCE_TOOLS.includes(tool))],
    mcpTools: [
      ...(capabilities.mcpServers.includes("vibestudio_workspace")
        ? (capabilities.mcpTools.vibestudio_workspace ?? []).map((tool) => `mcp__vibestudio_workspace__${tool}`)
        : []),
      ...selectedMcpTools.filter((tool) => DSH_MCP_RESOURCE_TOOLS.includes(tool))
    ]
  });
}
