import type { AgentCapabilitiesReport } from "./agent";
import type { ACP_PROTOCOL_VERSION } from "../acpProtocol";

export type HarnessId = "codex" | "deepseek";

export type HarnessCapabilityProfile = "codex" | "deepseek";

export type HarnessLaunchMode = "auto" | "manual";

export type HarnessInstallationState = "ready" | "missing" | "bridgeMissing" | "unsupported";

export type HarnessInstallationSource = "desktop" | "path" | "managed" | "manual";

export type HarnessAccountHomeSource = "harness-setting" | "environment" | "user-profile" | "microlink-legacy";

/** Sanitized, live discovery details. This is returned to the UI, never persisted. */
export interface HarnessInstallationInfo {
  id: HarnessId;
  state: HarnessInstallationState;
  source?: HarnessInstallationSource;
  /** The user's installed Codex CLI or DeepSeek CLI, when found. */
  executablePath?: string;
  version?: string;
  /** Effective ACP launch target selected by MicroLink. */
  launchCommand?: string;
  launchArgs?: string[];
  /** codex-acp adapter version, when the managed adapter is selected. */
  adapterVersion?: string;
  accountHomePath: string;
  accountHomeSource: HarnessAccountHomeSource;
  signedIn: boolean;
  /** Whether the installed Codex CLI exactly matches codex-acp's bundled Codex version. */
  codexExecutableCompatible?: boolean;
  detail?: string;
}

export interface HarnessConfiguration {
  id: HarnessId;
  name: string;
  description: string;
  /** Executable name or path. `node` is resolved to a compatible Node runtime. */
  command: string;
  args: string[];
  /** Extra working directory for the Agent process; empty uses the workspace. */
  cwd: string;
  env: Record<string, string>;
  capabilityProfile: HarnessCapabilityProfile;
  /** `auto` discovers the installed Harness; `manual` uses command/args below. */
  launchMode: HarnessLaunchMode;
  /** Fixed connection identities are seeded by MicroLink; launch details are user-configurable. */
  builtIn: boolean;
  /** Result of the last explicit connectivity test; never a live status. */
  verification?: HarnessVerification;
  /** Live discovery detail. It is dropped at the persistence boundary. */
  installation?: HarnessInstallationInfo;
}

export interface HarnessVerification {
  ok: boolean;
  checkedAt: number;
  agentName?: string;
  agentVersion?: string;
  protocolVersion?: typeof ACP_PROTOCOL_VERSION;
  capabilities?: AgentCapabilitiesReport;
  /** Signature of the resolved command, including its discovered executable/version. */
  launchSignature?: string;
  /** Human-readable failure reason; never contains file contents or tokens. */
  detail?: string;
}

export interface DeepSeekLoginStartResult {
  url: string;
}

export interface CodexLoginStartResult {
  started: boolean;
}

export interface CodexLoginState {
  running: boolean;
  signedIn: boolean;
  /** Authorization page to load in the in-app browser. */
  url?: string;
  /** One-time device code the user enters on the authorization page. */
  code?: string;
  updatedAt?: number;
  error?: string;
}

export interface DeepSeekLoginState {
  /** The temporary dsh web server is still running. */
  running: boolean;
  /** The credential store holds an account grant. */
  signedIn: boolean;
  /** dsh login page to load in the in-app browser. */
  url?: string;
  /** When this attempt observed a new or changed grant. */
  updatedAt?: number;
  error?: string;
}

export type HarnessProbeErrorCode =
  | "invalid-config"
  | "missing-command"
  | "not-executable"
  | "launch-failed"
  | "process-exited"
  | "protocol-mismatch"
  | "initialize-failed"
  | "session-failed"
  | "missing-harness"
  | "missing-bridge"
  | "unsupported-version"
  | "download-failed"
  | "integrity-failed"
  | "timeout"
  | "internal";

export interface HarnessProbeError {
  code: HarnessProbeErrorCode;
  /** What happened, in the user's language. */
  message: string;
  /** What the user can do next. */
  nextStep: string;
  /** Tail of the service's stderr, when it produced one. */
  stderr?: string;
}

export interface HarnessProbeReport {
  ok: boolean;
  checkedAt: number;
  durationMs: number;
  /** Resolved executable path, useful to show which install was actually used. */
  executable?: string;
  agentName?: string;
  agentVersion?: string;
  protocolVersion?: typeof ACP_PROTOCOL_VERSION;
  models?: string[];
  reasoningEfforts?: string[];
  capabilities?: AgentCapabilitiesReport;
  error?: HarnessProbeError;
}

export type HarnessUsageStatus = "ready" | "needsLogin" | "needsApiKey" | "invalidApiKey" | "noWindows" | "notSupported" | "error";

export interface HarnessUsageWindow {
  windowDurationMinutes: number;
  usedPercent: number;
  resetsAt: number | null;
}

export interface DeepSeekBalanceInfo {
  currency: "CNY" | "USD";
  totalBalance: string;
  grantedBalance: string;
  toppedUpBalance: string;
}

export interface HarnessUsageSnapshot {
  harnessId: HarnessId;
  status: HarnessUsageStatus;
  checkedAt: number;
  windows?: HarnessUsageWindow[];
  balances?: DeepSeekBalanceInfo[];
  balanceAvailable?: boolean;
}

export type CapabilityKind = "tools" | "mcpServers" | "skills" | "plugins";

export type ExtensionInventoryNote = "codexMcpEmpty" | "codexMcpSource" | "codexSkillsEmpty" | "codexSkillsSource" | "codexPluginsEmpty" | "codexPluginsSource" | "deepseekMcpSource" | "deepseekSkillsUnavailable" | "deepseekPluginsEmpty" | "deepseekProfileBundles";

export interface HarnessExtensionInventory {
  mcpServers: string[];
  skills: string[];
  plugins: string[];
  notes: Partial<Record<CapabilityKind, ExtensionInventoryNote>>;
}

export type ExtensionInventory = Record<string, HarnessExtensionInventory>;
