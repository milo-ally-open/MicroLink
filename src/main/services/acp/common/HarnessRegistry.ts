import type { AgentCapabilitySettings, AgentConfiguration, AgentPermissionProfile, HarnessCapabilityProfile, HarnessConfiguration, HarnessProbeReport, HarnessVerification, ReasoningEffort } from "../../../../shared/types";
import { capabilityProfileOf, defaultCapabilitiesFor, normalizeAgentCapabilities } from "../../../../shared/agentCapabilities";
import { defaultPromptFor } from "./agentPrompts";

/** A stored agent. Harness name/profile are derived from the registry, never persisted. */
export type StoredAgent = Omit<AgentConfiguration, "configured" | "setupHint" | "harnessName" | "harnessProfile">;
export type AgentTemplate = Omit<AgentConfiguration, "configured" | "setupHint">;

export const HARNESS_ID_PATTERN = /^[a-zA-Z0-9_-]{1,40}$/;
const AGENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_HARNESSES = 16;
const MAX_ARGS = 40;
const MAX_ARG_LENGTH = 4096;
const MAX_COMMAND_LENGTH = 2048;
const MAX_ENV_ENTRIES = 40;
const MAX_ENV_VALUE_LENGTH = 4096;

export function isHarnessId(value: unknown): value is string {
  return typeof value === "string" && HARNESS_ID_PATTERN.test(value);
}

export function isAgentId(value: string): value is string {
  return AGENT_ID_PATTERN.test(value);
}

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
}

export function isCodexReasoningEffort(value: string): boolean {
  return value === "" || value === "low" || value === "medium" || value === "high" || value === "xhigh";
}

export const DEFAULT_AGENT_PERMISSION: AgentPermissionProfile = { mode: "workspace-write", codexMode: "ask", readOnlyFolders: [] };

const PERMISSION_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;

export function normalizeAgentPermission(value: unknown): AgentPermissionProfile {
  if (!value || typeof value !== "object") return { ...DEFAULT_AGENT_PERMISSION, readOnlyFolders: [] };
  const candidate = value as Record<string, unknown>;
  // Legacy rows stored a coarse `scope`; both values map to the dsh default mode.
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

/** Built-in Harnesses ship as configuration only; their CLIs are installed separately. */
export function defaultHarnessConfigurations(): HarnessConfiguration[] {
  return [
    {
      id: "codex",
      name: "Codex",
      description: "连接本机安装的 Codex ACP 适配器（codex-acp）。",
      command: "codex-acp",
      args: [],
      cwd: "",
      env: {},
      capabilityProfile: "codex",
      builtIn: true
    },
    {
      id: "deepseek",
      name: "DeepSeek Harness",
      description: "连接本机 DeepSeek Harness 的 ACP profile（dsh --profile acp）。",
      command: "dsh",
      args: ["--profile", "acp"],
      cwd: "",
      env: {},
      capabilityProfile: "deepseek",
      builtIn: true
    }
  ];
}

export function defaultProfileForHarnessId(id: string): HarnessCapabilityProfile {
  return id === "codex" || id === "deepseek" ? id : "generic";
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

function normalizeEnv(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, entry]) => ENV_KEY_PATTERN.test(key) && typeof entry === "string" && entry.length <= MAX_ENV_VALUE_LENGTH)
    .slice(0, MAX_ENV_ENTRIES);
  return Object.fromEntries(entries.map(([key, entry]) => [key, entry as string]));
}

function optionalText(value: unknown, limit: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : undefined;
}

/** Keeps only what a connectivity test is allowed to persist. */
export function normalizeHarnessVerification(value: unknown): HarnessVerification | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.ok !== "boolean") return undefined;
  if (typeof candidate.checkedAt !== "number" || !Number.isFinite(candidate.checkedAt) || candidate.checkedAt <= 0) return undefined;
  const agentName = optionalText(candidate.agentName, 120);
  const agentVersion = optionalText(candidate.agentVersion, 120);
  const detail = optionalText(candidate.detail, 600);
  return {
    ok: candidate.ok,
    checkedAt: candidate.checkedAt,
    ...(agentName ? { agentName } : {}),
    ...(agentVersion ? { agentVersion } : {}),
    ...(detail ? { detail } : {})
  };
}

/** The subset of a report that survives a restart; the rest stays in the dialog. */
export function verificationFromReport(report: HarnessProbeReport): HarnessVerification {
  return {
    ok: report.ok,
    checkedAt: report.checkedAt,
    ...(report.agentName ? { agentName: report.agentName } : {}),
    ...(report.agentVersion ? { agentVersion: report.agentVersion } : {}),
    ...(report.error ? { detail: report.error.message.slice(0, 600) } : {})
  };
}

/**
 * Identity of a launch configuration. Editing the command, arguments,
 * directory, environment or capability profile invalidates an earlier test;
 * renaming or writing a description does not.
 */
export function harnessSignature(harness: HarnessConfiguration): string {
  const env = Object.entries(harness.env).sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify([harness.id, harness.command.trim(), harness.args, harness.cwd.trim(), env, harness.capabilityProfile]);
}

export function normalizeHarnessConfiguration(value: unknown): HarnessConfiguration | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id : "";
  if (!isHarnessId(id)) return null;
  const command = typeof candidate.command === "string" ? candidate.command.trim().slice(0, MAX_COMMAND_LENGTH) : "";
  const cwd = typeof candidate.cwd === "string" ? candidate.cwd.trim().slice(0, MAX_COMMAND_LENGTH) : "";
  const name = typeof candidate.name === "string" && candidate.name.trim() ? candidate.name.trim().slice(0, 60) : id;
  const verification = normalizeHarnessVerification(candidate.verification);
  return {
    id,
    name,
    description: typeof candidate.description === "string" ? candidate.description.slice(0, 1000) : "",
    command,
    args: normalizeArgs(candidate.args),
    cwd,
    env: normalizeEnv(candidate.env),
    capabilityProfile: capabilityProfileOf(candidate.capabilityProfile),
    builtIn: candidate.builtIn === true,
    ...(verification ? { verification } : {})
  };
}

export function normalizeHarnessList(value: unknown): HarnessConfiguration[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: HarnessConfiguration[] = [];
  for (const entry of value.slice(0, MAX_HARNESSES)) {
    const harness = normalizeHarnessConfiguration(entry);
    if (!harness || seen.has(harness.id)) continue;
    seen.add(harness.id);
    result.push(harness);
  }
  return result;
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
  return {
    id: harnessId,
    name: defaults?.name ?? harnessId,
    description: defaults?.description ?? "",
    command: command.slice(0, MAX_COMMAND_LENGTH),
    args: normalizeArgs(candidate.args),
    cwd: "",
    env: {},
    capabilityProfile: profile,
    builtIn: Boolean(defaults)
  };
}

export function capabilitiesForHarness(value: unknown, harness: HarnessConfiguration): AgentCapabilitySettings {
  return normalizeAgentCapabilities(value, capabilityProfileOf(harness.capabilityProfile));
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
 * Reads every settings shape MicroLink has written: the bare agent array, the
 * legacy `{ workspace, agents }` object, and the versioned Harness envelope.
 */
export function readSavedSettings(value: unknown): { harnesses: HarnessConfiguration[]; legacyAgents: unknown[] | null } {
  const defaults = defaultHarnessConfigurations();
  if (Array.isArray(value)) {
    return { harnesses: migrateHarnesses(value, defaults), legacyAgents: value };
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.harnesses)) {
      const harnesses = normalizeHarnessList(record.harnesses);
      return { harnesses: harnesses.length ? harnesses : defaults, legacyAgents: legacyEntriesToAgents(record) };
    }
    if (record.agents !== undefined) {
      const agents = legacyEntriesToAgents(record);
      return { harnesses: migrateHarnesses(agents, defaults), legacyAgents: agents };
    }
  }
  return { harnesses: defaults, legacyAgents: null };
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
    const requestedHarness = typeof candidate.harnessId === "string" ? candidate.harnessId : "";
    const harness = harnessById.get(requestedHarness);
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
