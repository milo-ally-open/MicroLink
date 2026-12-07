import type { AgentCapabilitySettings, AgentConfiguration, AgentId, AgentPermissionProfile, ReasoningEffort } from "../../../shared/contracts/agent";
import type { HarnessConfiguration } from "../../../shared/contracts/harness";
import { capabilityProfileOf, normalizeAgentCapabilities } from "../../../shared/agentCapabilities.ts";

/** Stored Agent data excludes runtime-derived connection readiness fields. */
export type StoredAgent = Omit<AgentConfiguration, "configured" | "setupHint" | "harnessName" | "harnessProfile">;
export type AgentTemplate = Omit<AgentConfiguration, "configured" | "setupHint">;

const AGENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const PERMISSION_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;

export const DEFAULT_AGENT_PERMISSION: AgentPermissionProfile = { mode: "workspace-write", codexMode: "ask", readOnlyFolders: [] };

export function isAgentId(value: string): value is AgentId {
  return AGENT_ID_PATTERN.test(value);
}

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function isCodexReasoningEffort(value: string): boolean {
  return value === "" || value === "low" || value === "medium" || value === "high" || value === "xhigh";
}

export function normalizeAgentPermission(value: unknown): AgentPermissionProfile {
  if (!value || typeof value !== "object") return { ...DEFAULT_AGENT_PERMISSION, readOnlyFolders: [] };
  const candidate = value as Record<string, unknown>;
  const mode = (PERMISSION_MODES as readonly string[]).includes(String(candidate.mode))
    ? candidate.mode as AgentPermissionProfile["mode"]
    : "workspace-write";
  const readOnlyFolders = Array.isArray(candidate.readOnlyFolders)
    ? [...new Set(candidate.readOnlyFolders.filter((entry): entry is string => typeof entry === "string" && entry.length > 0 && entry.length <= 4096))].slice(0, 32)
    : [];
  const codexMode = candidate.codexMode === "ask" || candidate.codexMode === "auto" || candidate.codexMode === "full"
    ? candidate.codexMode
    : mode === "danger-full-access" ? "full" : "ask";
  return { mode, codexMode, readOnlyFolders };
}

export function capabilitiesForHarness(value: unknown, harness: HarnessConfiguration): AgentCapabilitySettings {
  return normalizeAgentCapabilities(value, capabilityProfileOf(harness.capabilityProfile));
}

export function agentConfigurationSignature(agent: StoredAgent): string {
  return JSON.stringify({
    id: agent.id,
    harnessId: agent.harnessId,
    name: agent.name,
    role: agent.role,
    description: agent.description,
    instructions: agent.instructions,
    avatar: agent.avatar ?? "",
    isDefault: agent.isDefault,
    model: agent.model,
    reasoningEffort: agent.reasoningEffort ?? "",
    capabilities: agent.capabilities ?? null,
    permission: agent.permission ?? null
  });
}
