import type { AgentCapabilitySettings, CapabilityKind, HarnessCapabilityProfile } from "./types";

export interface AgentCapabilityOption {
  id: string;
  label: string;
  platform?: "windows" | "other";
  tools?: AgentCapabilityOption[];
}

export const HARNESS_PROFILES: HarnessCapabilityProfile[] = ["codex", "deepseek", "generic"];

export function isHarnessCapabilityProfile(value: unknown): value is HarnessCapabilityProfile {
  return typeof value === "string" && (HARNESS_PROFILES as readonly string[]).includes(value);
}

/** Unknown or missing profiles must never silently inherit another Harness's switches. */
export function capabilityProfileOf(value: unknown): HarnessCapabilityProfile {
  return isHarnessCapabilityProfile(value) ? value : "generic";
}

const MICROLINK_COMMUNICATION_SERVER: AgentCapabilityOption = {
  id: "microlink_agent_communication",
  label: "MicroLink Agent communication",
  tools: [{ id: "list_agents", label: "list_agents" }, { id: "send_message", label: "send_message" }, { id: "ask_user_question", label: "ask_user_question" }]
};

export const AGENT_CAPABILITY_OPTIONS: Record<HarnessCapabilityProfile, Record<CapabilityKind, AgentCapabilityOption[]>> = {
  codex: {
    // The ACP adapter does not provide a per-tool switch for Codex's native tools.
    // MicroLink-owned tools are configured under the MCP group below.
    tools: [],
    mcpServers: [{ ...MICROLINK_COMMUNICATION_SERVER, tools: [...(MICROLINK_COMMUNICATION_SERVER.tools ?? [])] }],
    skills: [{ id: "bundled", label: "Codex bundled Skills" }],
    plugins: [{ id: "installed", label: "Installed Codex Plugins" }]
  },
  deepseek: {
    tools: [
      // These are the tool schemas mounted by the shipped dsh-base ACP profile.
      // Optional packages and tools from other Harness presets are deliberately
      // omitted until MicroLink can discover and configure them for this process.
      ...[
        "apply_patch", "create_goal", "edit", "get_goal", "glob", "grep", "interrupt_agent",
        "job_kill", "job_list", "job_output", "list_agents",
        "list_subagent_models", "read", "read_image", "send_message", "skill", "subagent",
        "team_task_create", "team_task_get", "team_task_list", "team_task_update", "todo_write", "update_goal",
        "wait_agent", "web_fetch", "web_search", "workflow", "write"
      ].map((id) => ({ id, label: id })),
      // dsh-base mounts one shell adapter according to the host OS.
      { id: "bash", label: "bash", platform: "other" },
      { id: "pwsh", label: "pwsh", platform: "windows" }
    ],
    mcpServers: [{ ...MICROLINK_COMMUNICATION_SERVER, tools: [...(MICROLINK_COMMUNICATION_SERVER.tools ?? [])] }, {
      id: "deepseek_mcp_resources",
      label: "DeepSeek Harness MCP resources",
      tools: [
        { id: "list_mcp_resources", label: "list_mcp_resources" },
        { id: "list_mcp_resource_templates", label: "list_mcp_resource_templates" },
        { id: "read_mcp_resource", label: "read_mcp_resource" }
      ]
    }],
    skills: [{ id: "skills", label: "DeepSeek Harness Skills" }],
    // ACP profiles load their plugin composition process-wide. No per-extension isolation is advertised yet.
    plugins: []
  },
  // A Harness MicroLink has no vendor knowledge about: only the capabilities the
  // client itself contributes are controllable. Everything else belongs to the
  // ACP server and must not be shown as a switch that cannot take effect.
  generic: {
    tools: [],
    mcpServers: [{ ...MICROLINK_COMMUNICATION_SERVER, tools: [...(MICROLINK_COMMUNICATION_SERVER.tools ?? [])] }],
    skills: [],
    plugins: []
  }
};

export const DEFAULT_AGENT_CAPABILITIES: AgentCapabilitySettings = {
  mode: "preset",
  tools: [],
  mcpServers: [],
  mcpTools: {},
  skills: [],
  plugins: []
};

export function capabilityOptionsFor(profile: HarnessCapabilityProfile | undefined): Record<CapabilityKind, AgentCapabilityOption[]> {
  return AGENT_CAPABILITY_OPTIONS[profile ?? "generic"];
}

export function normalizeAgentCapabilities(value: unknown, profile?: HarnessCapabilityProfile): AgentCapabilitySettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_AGENT_CAPABILITIES, tools: [], mcpServers: [], skills: [], plugins: [] };
  const candidate = value as Record<string, unknown>;
  const mode = candidate.mode === "custom" ? "custom" : "preset";
  const options = capabilityOptionsFor(profile);
  const ids = (key: CapabilityKind): string[] => {
    const valid = profile ? new Set(options[key].map(({ id }) => id)) : null;
    return Array.isArray(candidate[key])
      ? [...new Set((candidate[key] as unknown[]).filter((item): item is string => typeof item === "string" && item.length <= 180 && (!valid || valid.has(item))))]
      : [];
  };
  const rawToolSelection = Array.isArray(candidate.tools)
    ? candidate.tools.filter((item): item is string => typeof item === "string" && item.length <= 180)
    : [];
  const selectedTools = ids("tools");
  const selectedServers = ids("mcpServers");
  const legacyCommunicationTools = rawToolSelection.filter((id) => id === "list_agents" || id === "send_message" || id === "ask_user_question");
  const dshMcpResourceToolIds = ["list_mcp_resources", "list_mcp_resource_templates", "read_mcp_resource"];
  const legacyDshMcpResourceTools = profile === "deepseek" ? rawToolSelection.filter((id) => (dshMcpResourceToolIds as readonly string[]).includes(id)) : [];
  const tools = profile === "codex"
    ? selectedTools.filter((id) => !(legacyCommunicationTools as readonly string[]).includes(id))
    : selectedTools;
  const hasMcpToolsSettings = Boolean(candidate.mcpTools && typeof candidate.mcpTools === "object" && !Array.isArray(candidate.mcpTools));
  const storedMcpTools = hasMcpToolsSettings ? candidate.mcpTools as Record<string, unknown> : {};
  const migrateDshMcpResourceTools = legacyDshMcpResourceTools.length > 0 && !Object.prototype.hasOwnProperty.call(storedMcpTools, "deepseek_mcp_resources");
  if (migrateDshMcpResourceTools && !selectedServers.includes("deepseek_mcp_resources")) selectedServers.push("deepseek_mcp_resources");
  const hasLegacyToolsSelection = Array.isArray(candidate.tools);
  const mcpTools = Object.fromEntries(options.mcpServers.flatMap((server) => {
    const configured = storedMcpTools[server.id];
    const prior = Array.isArray(configured)
      ? configured.filter((id): id is string => typeof id === "string" && server.tools?.some((tool) => tool.id === id) === true)
      : server.id === "deepseek_mcp_resources"
        ? legacyDshMcpResourceTools.filter((id) => server.tools?.some((tool) => tool.id === id))
        : legacyCommunicationTools.filter((id) => server.tools?.some((tool) => tool.id === id));
    const selected = hasMcpToolsSettings || hasLegacyToolsSelection ? prior : server.tools?.map(({ id }) => id) ?? [];
    return [[server.id, [...new Set(selected)]]];
  }));
  // Agents that already enabled the communication server pick up the question
  // tool automatically; it is an additive capability of the same MCP server.
  const communicationTools = mcpTools["microlink_agent_communication"];
  if (communicationTools?.length && !communicationTools.includes("ask_user_question")) {
    communicationTools.push("ask_user_question");
  }
  return { mode, tools, mcpServers: selectedServers, mcpTools, skills: ids("skills"), plugins: ids("plugins") };
}

export function defaultCapabilitiesFor(profile: HarnessCapabilityProfile | undefined): AgentCapabilitySettings {
  const options = capabilityOptionsFor(profile);
  return {
    mode: "preset",
    tools: options.tools.map(({ id }) => id),
    mcpServers: options.mcpServers.map(({ id }) => id),
    mcpTools: Object.fromEntries(options.mcpServers.map(({ id, tools }) => [id, tools?.map(({ id: toolId }) => toolId) ?? []])),
    skills: options.skills.map(({ id }) => id),
    plugins: options.plugins.map(({ id }) => id)
  };
}
