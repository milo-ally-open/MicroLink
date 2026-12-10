import type { HarnessCapabilityProfile, HarnessConfiguration, HarnessId } from "./harness";
import { ACP_PROTOCOL_LABEL } from "../acpProtocol";

export type AgentId = string;

export type ReasoningEffort = "" | "low" | "medium" | "high" | "xhigh" | (string & {});

export interface AgentCapabilitySettings {
  mode: "preset" | "custom";
  tools: string[];
  mcpServers: string[];
  mcpTools: Record<string, string[]>;
  skills: string[];
  plugins: string[];
}

export type AgentConnectionState = "offline" | "connecting" | "online" | "busy" | "error";

export interface AgentPermissionProfile {
  /** Mirrors dsh's `DSH_PERMISSION_MODE`: read-only, workspace-write, danger-full-access. */
  mode: "read-only" | "workspace-write" | "danger-full-access";
  /** Codex ACP exposes review presets separately from DSH permission presets. */
  codexMode?: "ask" | "auto" | "full";
  /** Workspace folders excluded from dsh's writable roots and from VibeStudio's own writes. */
  readOnlyFolders: string[];
}

export interface AgentConfiguration {
  id: AgentId;
  harnessId: HarnessId;
  /** Display name and capability profile copied from the Harness for the renderer. */
  harnessName: string;
  harnessProfile: HarnessCapabilityProfile;
  name: string;
  role: string;
  description: string;
  instructions: string;
  avatar?: string;
  isDefault: boolean;
  model: string;
  reasoningEffort?: ReasoningEffort;
  /** Missing settings from legacy rows mean use the Harness preset. */
  capabilities?: AgentCapabilitySettings;
  permission: AgentPermissionProfile;
  configured: boolean;
  setupHint: string;
}

export interface AgentModelOption {
  value: string;
  name: string;
  description?: string;
  /** Opaque ACP selector value; `value` remains the model id stored by the app. */
  configValue?: string;
  providerId?: string;
}

export interface AgentCapabilitiesReport {
  /** Whether `session/new` accepts `additionalDirectories`. */
  additionalDirectories: boolean;
  /** Whether session lifecycle requests accept a system prompt. */
  systemPrompt: boolean;
  sessionList: boolean;
  sessionResume: boolean;
}

export interface AgentModelCatalog {
  optionId: string | null;
  currentValue: string;
  options: AgentModelOption[];
  advertised: boolean;
  reasoningOption: {
    optionId: string;
    currentValue: string;
    options: AgentModelOption[];
    advertised: boolean;
  } | null;
}

export interface AgentRuntimeState {
  id: AgentId;
  state: AgentConnectionState;
  detail?: string;
  sessions: Array<{ roomId: string; status: AgentConnectionState }>;
}

export interface RuntimeStatus {
  protocol: typeof ACP_PROTOCOL_LABEL;
  workspace: string;
  nodeVersion: string | null;
  harnesses: HarnessConfiguration[];
  agents: AgentConfiguration[];
  agentTemplates: AgentConfiguration[];
  live: Record<AgentId, AgentRuntimeState>;
  communicationMcp: {
    running: boolean;
    endpoint: string | null;
    registrations: Array<{ roomId: string; agentId: AgentId }>;
  };
}

export interface AgentUpdate {
  id: AgentId;
  harnessId: HarnessId;
  name: string;
  role: string;
  description: string;
  instructions?: string;
  avatar?: string;
  isDefault?: boolean;
  model: string;
  reasoningEffort?: ReasoningEffort;
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}
