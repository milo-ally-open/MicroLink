import type { HarnessConfiguration, HarnessId } from "../../../../../../shared/contracts/harness.ts";
import { capabilityProfileOf, defaultCapabilitiesFor } from "../../../../../../shared/agentCapabilities.ts";
import { defaultPromptFor } from "./agentPrompts.ts";
import { capabilitiesForHarness, DEFAULT_AGENT_PERMISSION, isAgentId, isCodexReasoningEffort, isReasoningEffort, normalizeAgentPermission, type AgentTemplate, type StoredAgent } from "../../../../../../core/domain/agent/AgentConfiguration.ts";
import { defaultHarnessConfigurations, defaultProfileForHarnessId, isHarnessId, normalizeHarnessList } from "../../../../../../core/domain/harness/HarnessConfiguration.ts";
import { applyKnownLegacyLaunchMigrations, type HarnessLaunchMigrationBackup } from "../../../../../../core/domain/harness/harnessLaunchMigration.ts";
export type { HarnessLaunchMigrationBackup } from "../../../../../../core/domain/harness/harnessLaunchMigration.ts";
export type { AgentTemplate, StoredAgent } from "../../../../../../core/domain/agent/AgentConfiguration.ts";
export { defaultHarnessConfigurations, defaultProfileForHarnessId, isHarnessId, normalizeHarnessList } from "../../../../../../core/domain/harness/HarnessConfiguration.ts";

const MAX_ARGS = 40;
const MAX_ARG_LENGTH = 4096;
const MAX_COMMAND_LENGTH = 2048;

export interface SavedSettingsRead {
  harnesses: HarnessConfiguration[];
  legacyAgents: unknown[] | null;
  migrations: HarnessLaunchMigrationBackup[];
}

export function agentTemplateForHarness(harness: HarnessConfiguration): AgentTemplate {
  const profile = capabilityProfileOf(harness.capabilityProfile);
  return {
    id: harness.id,
    harnessId: harness.id,
    harnessName: harness.name,
    harnessProfile: profile,
    name: harness.name,
    role: harness.name,
    description: harness.description,
    instructions: defaultPromptFor(profile),
    avatar: "",
    isDefault: false,
    model: "",
    reasoningEffort: "",
    capabilities: defaultCapabilitiesFor(profile),
    permission: { ...DEFAULT_AGENT_PERMISSION, readOnlyFolders: [] }
  };
}

function normalizeArgs(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((arg): arg is string => typeof arg === "string" && arg.length <= MAX_ARG_LENGTH).slice(0, MAX_ARGS);
}

/**
 * Recovers a Harness entry from a pre-v2 agent row, which used to carry its own
 * command and arguments. This keeps existing installations launching exactly the
 * adapter paths they already stored.
 */
export function harnessFromLegacyAgent(value: unknown): HarnessConfiguration | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const harnessId = typeof candidate.harnessId === "string" && isHarnessId(candidate.harnessId)
    ? candidate.harnessId
    : typeof candidate.id === "string" && isHarnessId(candidate.id) ? candidate.id : "";
  if (!harnessId) return null;
  const command = typeof candidate.command === "string" ? candidate.command.trim() : "";
  const defaults = defaultHarnessConfigurations().find((harness) => harness.id === harnessId);
  if (!command) return defaults ?? null;
  const profile = defaultProfileForHarnessId(harnessId);
  const launchMode = defaults && command === defaults.command && JSON.stringify(normalizeArgs(candidate.args)) === JSON.stringify(defaults.args)
    ? "auto"
    : "manual";
  return {
    id: harnessId,
    name: defaults?.name ?? harnessId,
    description: defaults?.description ?? "",
    command: command.slice(0, MAX_COMMAND_LENGTH),
    args: normalizeArgs(candidate.args),
    cwd: "",
    env: {},
    capabilityProfile: profile,
    launchMode,
    builtIn: Boolean(defaults)
  };
}

function legacyEntriesToAgents(record: Record<string, unknown>): unknown[] {
  if (Array.isArray(record.agents)) return record.agents;
  if (!record.agents || typeof record.agents !== "object") return [];
  return Object.entries(record.agents as Record<string, unknown>)
    .map(([id, entry]) => ({ ...(entry && typeof entry === "object" ? entry as Record<string, unknown> : {}), id, harnessId: id }));
}

function migrateHarnesses(legacyAgents: unknown[], defaults: HarnessConfiguration[]): HarnessConfiguration[] {
  const recovered = new Map<string, HarnessConfiguration>();
  for (const entry of legacyAgents) {
    const harness = harnessFromLegacyAgent(entry);
    if (harness && !recovered.has(harness.id)) recovered.set(harness.id, harness);
  }
  for (const seed of defaults) if (!recovered.has(seed.id)) recovered.set(seed.id, seed);
  return [...recovered.values()];
}

/**
 * Reads every settings shape VibeStudio has written: the bare agent array, the
 * legacy `{ workspace, agents }` object, and the versioned Harness envelope.
 */
export function readSavedSettings(value: unknown): SavedSettingsRead {
  const defaults = defaultHarnessConfigurations();
  if (Array.isArray(value)) {
    return { ...applyKnownLegacyLaunchMigrations(migrateHarnesses(value, defaults)), legacyAgents: value };
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.harnesses)) {
      const saved = new Map(normalizeHarnessList(record.harnesses).map((harness) => [harness.id, harness]));
      const harnesses = defaults.map((fallback) => ({ ...fallback, ...saved.get(fallback.id), id: fallback.id, name: fallback.name, description: fallback.description, capabilityProfile: fallback.capabilityProfile, builtIn: true }));
      return { ...applyKnownLegacyLaunchMigrations(harnesses), legacyAgents: legacyEntriesToAgents(record) };
    }
    if (record.agents !== undefined) {
      const agents = legacyEntriesToAgents(record);
      return { ...applyKnownLegacyLaunchMigrations(migrateHarnesses(agents, defaults)), legacyAgents: agents };
    }
  }
  return { harnesses: defaults, legacyAgents: null, migrations: [] };
}

/** Rebuilds stored agents from persisted rows, validating everything the UI could have sent. */
export function restoreAgentDefinitions(entries: unknown[], harnesses: HarnessConfiguration[], templates: AgentTemplate[]): StoredAgent[] {
  const harnessById = new Map(harnesses.map((harness) => [harness.id, harness]));
  const result: StoredAgent[] = [];
  const seen = new Set<string>();
  let selectedDefault = false;
  for (const value of entries) {
    if (!value || typeof value !== "object") continue;
    const candidate = value as Record<string, unknown>;
    const id = typeof candidate.id === "string" ? candidate.id : "";
    if (!isAgentId(id) || seen.has(id)) continue;
    const harness = isHarnessId(candidate.harnessId) ? harnessById.get(candidate.harnessId) : undefined;
    if (!harness) continue;
    seen.add(id);
    const base = templates.find((agent) => agent.id === id) ?? agentTemplateForHarness(harness);
    const profile = capabilityProfileOf(harness.capabilityProfile);
    const model = typeof candidate.model === "string" && candidate.model.length <= 180 && !/[\r\n\0]/.test(candidate.model) ? candidate.model.trim() : base.model;
    const savedEffort = isReasoningEffort(candidate.reasoningEffort) ? candidate.reasoningEffort : base.reasoningEffort ?? "";
    const reasoningEffort = profile === "codex" && !isCodexReasoningEffort(savedEffort) ? base.reasoningEffort ?? "" : savedEffort;
    const instructions = typeof candidate.instructions === "string" && candidate.instructions.length <= 20000 ? candidate.instructions : base.instructions;
    const avatar = typeof candidate.avatar === "string" && candidate.avatar.length <= 1_500_000 && candidate.avatar.startsWith("data:image/") ? candidate.avatar : "";
    const wantsDefault = typeof candidate.isDefault === "boolean" ? candidate.isDefault : id === "codex";
    const definition: StoredAgent = {
      id,
      harnessId: harness.id,
      name: typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim().slice(0, 60) : base.name,
      role: typeof candidate.role === "string" && candidate.role.trim() ? candidate.role.trim().slice(0, 100) : base.role,
      description: typeof candidate.description === "string" ? candidate.description.slice(0, 1000) : base.description,
      instructions,
      avatar,
      isDefault: wantsDefault && !selectedDefault,
      model,
      reasoningEffort,
      capabilities: capabilitiesForHarness(candidate.capabilities, harness),
      permission: normalizeAgentPermission(candidate.permission)
    };
    if (definition.isDefault) selectedDefault = true;
    result.push(definition);
  }
  return result;
}
