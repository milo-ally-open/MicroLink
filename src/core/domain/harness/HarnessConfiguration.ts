import type { HarnessCapabilityProfile, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessVerification } from "../../../shared/contracts/harness.ts";
import { ACP_PROTOCOL_VERSION } from "../../../shared/acpProtocol.ts";
import type { AgentCapabilitiesReport } from "../../../shared/contracts/agent.ts";

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_ARGS = 40;
const MAX_ARG_LENGTH = 4096;
const MAX_COMMAND_LENGTH = 2048;
const MAX_ENV_ENTRIES = 40;
const MAX_ENV_VALUE_LENGTH = 4096;

/** The product currently supports only these two installed Harness adapters. */
export function defaultHarnessConfigurations(): HarnessConfiguration[] {
  return [
    { id: "codex", name: "Codex", description: "连接本机安装的 Codex。VibeStudio 会管理所需的 ACP 适配器。", command: "codex-acp", args: [], cwd: "", env: {}, capabilityProfile: "codex", launchMode: "auto", builtIn: true },
    { id: "deepseek", name: "DeepSeek Harness", description: "连接本机安装的 DeepSeek Harness ACP profile。", command: "dsh", args: ["--profile", "acp"], cwd: "", env: {}, capabilityProfile: "deepseek", launchMode: "auto", builtIn: true }
  ];
}

export function isHarnessId(value: unknown): value is HarnessId {
  return value === "codex" || value === "deepseek";
}

export function defaultProfileForHarnessId(id: HarnessId): HarnessCapabilityProfile {
  return id === "deepseek" ? "deepseek" : "codex";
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

export function normalizeHarnessVerification(value: unknown): HarnessVerification | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.ok !== "boolean" || typeof candidate.checkedAt !== "number" || !Number.isFinite(candidate.checkedAt) || candidate.checkedAt <= 0) return undefined;
  const agentName = optionalText(candidate.agentName, 120);
  const agentVersion = optionalText(candidate.agentVersion, 120);
  const detail = optionalText(candidate.detail, 600);
  const launchSignature = optionalText(candidate.launchSignature, 2000);
  const protocolVersion = candidate.protocolVersion === ACP_PROTOCOL_VERSION ? ACP_PROTOCOL_VERSION : undefined;
  const rawCapabilities = candidate.capabilities && typeof candidate.capabilities === "object" && !Array.isArray(candidate.capabilities)
    ? candidate.capabilities as Record<string, unknown>
    : null;
  const capabilities: AgentCapabilitiesReport | undefined = rawCapabilities
    ? {
      additionalDirectories: rawCapabilities.additionalDirectories === true,
      systemPrompt: rawCapabilities.systemPrompt === true,
      sessionList: rawCapabilities.sessionList === true,
      sessionResume: rawCapabilities.sessionResume === true
    }
    : undefined;
  return {
    ok: candidate.ok,
    checkedAt: candidate.checkedAt,
    ...(agentName ? { agentName } : {}),
    ...(agentVersion ? { agentVersion } : {}),
    ...(protocolVersion ? { protocolVersion } : {}),
    ...(capabilities ? { capabilities } : {}),
    ...(launchSignature ? { launchSignature } : {}),
    ...(detail ? { detail } : {})
  };
}

/** The subset of a report that survives a restart; the rest stays in the dialog. */
export function verificationFromReport(report: HarnessProbeReport, launchSignature?: string): HarnessVerification {
  return {
    ok: report.ok,
    checkedAt: report.checkedAt,
    ...(report.agentName ? { agentName: report.agentName } : {}),
    ...(report.agentVersion ? { agentVersion: report.agentVersion } : {}),
    ...(report.protocolVersion ? { protocolVersion: report.protocolVersion } : {}),
    ...(report.capabilities ? { capabilities: report.capabilities } : {}),
    ...(launchSignature ? { launchSignature } : {}),
    ...(report.error ? { detail: report.error.message.slice(0, 600) } : {})
  };
}

/** Identity of a launch config; display name and description do not affect verification. */
export function harnessSignature(harness: HarnessConfiguration, resolvedLaunch?: { command: string; args: string[]; executablePath?: string; version?: string }): string {
  const env = Object.entries(harness.env).sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify([
    harness.id,
    harness.launchMode,
    harness.command.trim(),
    harness.args,
    harness.cwd.trim(),
    env,
    harness.capabilityProfile,
    resolvedLaunch ? [resolvedLaunch.command, resolvedLaunch.args, resolvedLaunch.executablePath ?? "", resolvedLaunch.version ?? ""] : null
  ]);
}

export function normalizeHarnessConfiguration(value: unknown): HarnessConfiguration | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === "string" ? candidate.id : "";
  if (!isHarnessId(id)) return null;
  const defaults = defaultHarnessConfigurations().find((harness) => harness.id === id);
  if (!defaults) return null;
  const verification = normalizeHarnessVerification(candidate.verification);
  const command = typeof candidate.command === "string" ? candidate.command.trim().slice(0, MAX_COMMAND_LENGTH) : "";
  const args = normalizeArgs(candidate.args);
  const launchMode = candidate.launchMode === "auto" || candidate.launchMode === "manual"
    ? candidate.launchMode
    : command === defaults.command && JSON.stringify(args) === JSON.stringify(defaults.args) ? "auto" : "manual";
  return {
    id,
    name: defaults.name,
    description: defaults.description,
    command,
    args,
    cwd: typeof candidate.cwd === "string" ? candidate.cwd.trim().slice(0, MAX_COMMAND_LENGTH) : "",
    env: normalizeEnv(candidate.env),
    capabilityProfile: defaults.capabilityProfile,
    launchMode,
    builtIn: true,
    ...(verification ? { verification } : {})
  };
}

export function normalizeHarnessList(value: unknown): HarnessConfiguration[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: HarnessConfiguration[] = [];
  for (const entry of value) {
    const harness = normalizeHarnessConfiguration(entry);
    if (!harness || seen.has(harness.id)) continue;
    seen.add(harness.id);
    result.push(harness);
  }
  return result;
}
