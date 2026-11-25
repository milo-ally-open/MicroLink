import type { AgentCapabilitySettings, AgentPermissionProfile, HarnessConfiguration } from "../../../../shared/types";

/** The per-Agent settings dsh turns into its own environment. */
export interface DeepSeekEnvironmentAgent {
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}

/** dsh MCP tools the capability policy may whitelist individually. */
const DSH_MCP_RESOURCE_TOOLS = ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];

/**
 * Points dsh at MicroLink's own home, mirrors the Agent's permission preset and
 * turns a custom capability selection into dsh's policy environment. `environment`
 * is mutated in place and already holds the Harness configuration.
 */
export function applyDeepSeekEnvironment(
  environment: NodeJS.ProcessEnv,
  harness: HarnessConfiguration | undefined,
  agent: DeepSeekEnvironmentAgent | undefined,
  paths: { defaultHomePath: string }
): void {
  // Mirrors CODEX_HOME: dsh must own its profiles, sessions and storages, so it
  // never writes into the user's shared ~/.dsh while running under MicroLink.
  const configured = Object.entries(harness?.env ?? {}).find(([key]) => key.toUpperCase() === "DSH_HOME")?.[1]?.trim();
  environment.DSH_HOME = configured || paths.defaultHomePath;
  // dsh's own permission preset: read-only / workspace-write / danger-full-access.
  environment.DSH_PERMISSION_MODE = agent?.permission?.mode ?? "workspace-write";
  environment.MICROLINK_AGENT_CAPABILITY_POLICY = capabilityPolicy(agent?.capabilities);
}

function capabilityPolicy(capabilities: AgentCapabilitySettings | undefined): string {
  if (capabilities?.mode !== "custom") return "";
  const selectedMcpTools = capabilities.mcpServers.includes("microlink_agent_communication") && capabilities.mcpServers.includes("deepseek_mcp_resources")
    ? capabilities.mcpTools.deepseek_mcp_resources ?? []
    : [];
  return JSON.stringify({
    mode: "custom",
    tools: [...capabilities.tools, ...selectedMcpTools.filter((tool) => DSH_MCP_RESOURCE_TOOLS.includes(tool))],
    mcpTools: [
      ...(capabilities.mcpServers.includes("microlink_agent_communication")
        ? (capabilities.mcpTools.microlink_agent_communication ?? []).map((tool) => `mcp__microlink_agent_communication__${tool}`)
        : []),
      ...selectedMcpTools.filter((tool) => DSH_MCP_RESOURCE_TOOLS.includes(tool))
    ]
  });
}
