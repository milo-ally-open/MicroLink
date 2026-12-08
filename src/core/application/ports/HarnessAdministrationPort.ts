import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentUpdate } from "../../../shared/contracts/agent";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot } from "../../../shared/contracts/harness";

/** Harness setup and account capabilities, separate from live ACP sessions. */
export interface HarnessAdministrationPort {
  configureAgents(updates: AgentUpdate[]): Promise<AgentConfiguration[]>;
  configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  refreshHarnessInstallations(harnesses?: HarnessConfiguration[]): Promise<HarnessConfiguration[]>;
  testHarnessConfiguration(value: HarnessConfiguration): Promise<HarnessProbeReport>;
  listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog>;
  getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport>;
  authenticateAgent(agentId: AgentId): Promise<void>;
  authenticateHarness(harnessId: HarnessId): Promise<void>;
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult>;
  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState;
  cancelDeepSeekLogin(harnessId: HarnessId): void;
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult>;
  getCodexLoginState(harnessId: HarnessId): CodexLoginState;
  cancelCodexLogin(harnessId: HarnessId): void;
  getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot>;
  hasDeepSeekUsageApiKey(): boolean;
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void>;
}
