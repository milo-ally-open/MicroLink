import { randomUUID } from "node:crypto";
import type { AgentCapabilitiesReport, AgentConfiguration, AgentId, AgentModelCatalog, AgentUpdate } from "../../../shared/contracts/agent";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, ExtensionInventory, HarnessConfiguration, HarnessId, HarnessProbeReport, HarnessUsageSnapshot } from "../../../shared/contracts/harness";
import { capabilityProfileOf } from "../../../shared/agentCapabilities";
import type { HarnessAdministrationPort } from "../../../core/application/ports/HarnessAdministrationPort";
import type { PermissionRequestPort } from "../../../core/application/ports/PermissionRequestPort";
import type { AgentToolServerPort } from "../../../core/application/ports/AgentToolServerPort";
import type { HarnessInstallationApplicationService } from "../../../core/application/harness/HarnessInstallationApplicationService";
import type { AcpConfigurationRegistry } from "./AcpConfigurationRegistry";
import type { AcpConversationSessionService } from "./AcpConversationSessionService";
import type { HarnessLaunchService } from "./HarnessLaunchService";
import type { HarnessConfigurationProbeService } from "./HarnessConfigurationProbeService";
import type { HarnessAuthenticationService } from "./HarnessAuthenticationService";
import type { HarnessUsageService } from "../usage/HarnessUsageService";
import { AcpConnection } from "./common/AcpConnection";
import { collectExtensionInventory } from "./common/extensionInventory";
import { resolveCodexHome } from "./common/harnessAccountHome";
import { resolveHarnessDshHome } from "./dsh/dshHome";
import { normalizeHarnessConfiguration } from "../../../core/domain/harness/HarnessConfiguration";
import { configuredAgent } from "./HarnessLaunchService";

/** ACP adapter for Harness setup, authentication, discovery, and account capabilities. */
export class AcpHarnessAdministrationService implements HarnessAdministrationPort {
  constructor(private readonly dependencies: {
    userDataPath: string;
    configuration: AcpConfigurationRegistry;
    installations: HarnessInstallationApplicationService;
    launch: HarnessLaunchService;
    probe: HarnessConfigurationProbeService;
    authentication: HarnessAuthenticationService;
    sessions: AcpConversationSessionService;
    permissions: PermissionRequestPort;
    communication: AgentToolServerPort;
    usage: HarnessUsageService;
    openExternal: (url: string) => Promise<void>;
  }) {}

  getHarnesses(): HarnessConfiguration[] {
    return this.dependencies.configuration.harnessConfigurations.map((harness) => {
      const installation = this.dependencies.installations.get(harness.id);
      return { ...harness, args: [...harness.args], env: { ...harness.env }, ...(installation ? { installation } : {}) };
    });
  }

  async refreshHarnessInstallations(requested?: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    const targets = requested?.length
      ? requested.map(normalizeHarnessConfiguration).filter((value): value is HarnessConfiguration => Boolean(value))
      : this.dependencies.configuration.harnessConfigurations;
    if (requested && targets.length !== requested.length) throw new Error("Invalid Harness discovery request.");
    await this.dependencies.installations.refresh(targets);
    if (!requested) return this.getHarnesses();
    return targets.map((harness) => ({ ...harness, installation: this.dependencies.installations.get(harness.id) }));
  }

  getAgents(): AgentConfiguration[] {
    return this.dependencies.configuration.agentDefinitions.map((agent) => {
      const harness = this.dependencies.configuration.getHarness(agent.harnessId);
      return configuredAgent(agent, harness, this.dependencies.launch.inspect(agent, harness ?? null));
    });
  }

  getPermissionProfile(agentId: AgentId): (AgentConfiguration["permission"] & { harnessProfile: string }) | null {
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    return agent ? { ...agent.permission, harnessProfile: agent.harnessProfile } : null;
  }

  async getExtensionInventory(): Promise<ExtensionInventory> {
    const harnesses = this.dependencies.configuration.harnessConfigurations;
    return collectExtensionInventory({
      harnesses: this.getHarnesses(),
      codexHomePath: resolveCodexHome(harnesses.find((harness) => capabilityProfileOf(harness.capabilityProfile) === "codex"), this.dependencies.userDataPath).path,
      deepseekHome: () => resolveHarnessDshHome(
        harnesses.find((harness) => capabilityProfileOf(harness.capabilityProfile) === "deepseek"),
        this.dependencies.userDataPath
      )
    });
  }

  async configureAgents(updates: AgentUpdate[]): Promise<AgentConfiguration[]> {
    await this.dependencies.configuration.configureAgents(updates);
    return this.getAgents();
  }

  async configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    await this.dependencies.configuration.configureHarnesses(harnesses);
    return this.getHarnesses();
  }

  testHarnessConfiguration(value: HarnessConfiguration): Promise<HarnessProbeReport> {
    return this.dependencies.probe.test(value);
  }

  async listAgentModels(agentId: AgentId, modelOverride?: string): Promise<AgentModelCatalog> {
    const agent = this.requireConfiguredAgent(agentId);
    const requestedModel = modelOverride?.trim();
    const current = this.dependencies.sessions.currentForAgent(agentId);
    if (current && (requestedModel === undefined || requestedModel === agent.model)) {
      await current.start();
      return current.getModelCatalog();
    }
    const { launch, environment } = this.dependencies.launch.requireLaunch(agent);
    const workspace = this.dependencies.sessions.latestWorkspace();
    const probeAgent = requestedModel === undefined ? agent : { ...agent, model: requestedModel };
    const probe = new AcpConnection(
      probeAgent, `model-catalog-${randomUUID()}`, launch, workspace, this.dependencies.permissions,
      this.dependencies.communication, () => undefined,
      requestedModel === undefined ? environment : this.dependencies.launch.environmentForAgent(probeAgent),
      this.dependencies.openExternal
    );
    try { await probe.start(); return probe.getModelCatalog(); }
    finally { await probe.close(); }
  }

  async getAgentCapabilities(agentId: AgentId): Promise<AgentCapabilitiesReport> {
    const agent = this.requireConfiguredAgent(agentId);
    const current = this.dependencies.sessions.currentForAgent(agentId);
    if (current) { await current.start(); return current.getCapabilities(); }
    const { launch, environment } = this.dependencies.launch.requireLaunch(agent);
    const probe = new AcpConnection(
      agent, `capabilities-${randomUUID()}`, launch, this.dependencies.sessions.latestWorkspace(),
      this.dependencies.permissions, this.dependencies.communication, () => undefined, environment, this.dependencies.openExternal
    );
    try { await probe.start(); return probe.getCapabilities(); }
    finally { await probe.close(); }
  }

  authenticateAgent(agentId: AgentId): Promise<void> { return this.dependencies.authentication.authenticateAgent(agentId); }
  authenticateHarness(harnessId: HarnessId): Promise<void> { return this.dependencies.authentication.authenticateHarness(harnessId); }
  startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult> { return this.dependencies.authentication.startDeepSeekLogin(harnessId); }
  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState { return this.dependencies.authentication.getDeepSeekLoginState(harnessId); }
  cancelDeepSeekLogin(harnessId: HarnessId): void { this.dependencies.authentication.cancelDeepSeekLogin(harnessId); }
  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult> { return this.dependencies.authentication.startCodexLogin(harnessId); }
  getCodexLoginState(harnessId: HarnessId): CodexLoginState { return this.dependencies.authentication.getCodexLoginState(harnessId); }
  cancelCodexLogin(harnessId: HarnessId): void { this.dependencies.authentication.cancelCodexLogin(harnessId); }

  async getHarnessUsage(harnessId: HarnessId): Promise<HarnessUsageSnapshot> {
    const harness = this.dependencies.configuration.getHarness(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    const profile = capabilityProfileOf(harness.capabilityProfile);
    if (profile !== "codex" && profile !== "deepseek") return { harnessId, status: "notSupported", checkedAt: Date.now() };
    return { ...await this.dependencies.usage.read(harness), harnessId };
  }

  hasDeepSeekUsageApiKey(): boolean { return this.dependencies.usage.hasDeepSeekApiKey(); }
  saveDeepSeekUsageApiKey(apiKey: string): Promise<void> { return this.dependencies.usage.saveDeepSeekApiKey(apiKey); }

  private requireConfiguredAgent(agentId: AgentId): AgentConfiguration {
    const agent = this.getAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agent.configured) throw new Error(agent?.setupHint || "Agent 尚未配置。");
    return agent;
  }
}
