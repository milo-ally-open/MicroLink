import type { AgentConfiguration, AgentId, AgentUpdate } from "../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration, HarnessId } from "../../../../shared/contracts/harness.ts";
import type { AgentSettingsApplicationService } from "../../../../core/application/agent/AgentSettingsApplicationService.ts";
import { capabilitiesForHarness, type AgentTemplate, type StoredAgent } from "../../../../core/domain/agent/AgentConfiguration.ts";
import { defaultHarnessConfigurations } from "../../../../core/domain/harness/HarnessConfiguration.ts";
import { agentTemplateForHarness, restoreAgentDefinitions } from "./protocol/common/HarnessRegistry.ts";
import type { DeepSeekPatches } from "../dsh/index.ts";

/** Owns the in-memory Harness and Agent configuration used by the ACP runtime. */
export class AcpConfigurationRegistry {
  private readonly harnesses = new Map<HarnessId, HarnessConfiguration>();
  private readonly agents = new Map<AgentId, StoredAgent>();

  constructor(private readonly dependencies: {
    settings: AgentSettingsApplicationService;
    deepseekPatches: DeepSeekPatches;
    disposeAgent: (agentId: AgentId) => void;
    cancelHarnessLogins: (harnessId: HarnessId) => void;
    verificationFor: (harness: HarnessConfiguration) => HarnessConfiguration["verification"];
    saveSettings: () => Promise<void>;
  }) {
    const defaults = defaultHarnessConfigurations();
    for (const harness of defaults) this.harnesses.set(harness.id, harness);
    const agents = this.defaultAgents();
    if (agents.length) agents[0].isDefault = true;
    for (const agent of agents) this.agents.set(agent.id, agent);
  }

  getHarness(id: HarnessId): HarnessConfiguration | undefined { return this.harnesses.get(id); }
  getAgent(id: AgentId): StoredAgent | undefined { return this.agents.get(id); }
  get harnessConfigurations(): HarnessConfiguration[] { return [...this.harnesses.values()]; }
  get agentDefinitions(): StoredAgent[] { return [...this.agents.values()]; }

  defaultTemplates(): AgentTemplate[] {
    return this.harnessConfigurations.map((harness) => agentTemplateForHarness(harness));
  }

  definitionFromTemplate(template: AgentTemplate): StoredAgent {
    const { harnessName: _harnessName, harnessProfile: _harnessProfile, ...definition } = template;
    return definition;
  }

  restoreAgents(entries: unknown[]): void {
    this.agents.clear();
    for (const agent of restoreAgentDefinitions(entries, this.harnessConfigurations, this.defaultTemplates())) {
      this.agents.set(agent.id, agent);
    }
  }

  replaceHarnesses(harnesses: readonly HarnessConfiguration[]): void {
    this.harnesses.clear();
    for (const harness of harnesses) this.harnesses.set(harness.id, harness);
  }

  updateHarness(harness: HarnessConfiguration): void { this.harnesses.set(harness.id, harness); }

  async configureAgents(updates: AgentUpdate[]): Promise<StoredAgent[]> {
    const prepared = this.dependencies.settings.prepareConfiguration({
      updates,
      currentAgents: this.agentDefinitions,
      harnesses: this.harnessConfigurations,
      templates: this.defaultTemplates()
    });
    for (const id of prepared.changedAgentIds) this.dependencies.disposeAgent(id);
    this.agents.clear();
    for (const agent of prepared.agents) this.agents.set(agent.id, agent);
    await this.writeAgentPatches();
    await this.dependencies.saveSettings();
    return this.agentDefinitions;
  }

  async configureHarnesses(harnesses: HarnessConfiguration[]): Promise<HarnessConfiguration[]> {
    const prepared = this.dependencies.settings.prepareHarnessConfiguration({
      harnesses,
      currentHarnesses: this.harnessConfigurations,
      agents: this.agentDefinitions,
      verificationFor: (harness) => this.dependencies.verificationFor(harness)
    });
    const changed = new Set(prepared.changedHarnessIds);
    for (const id of changed) this.dependencies.cancelHarnessLogins(id);
    this.replaceHarnesses(prepared.harnesses);
    for (const agent of this.agents.values()) {
      const harness = this.harnesses.get(agent.harnessId);
      if (!harness) continue;
      agent.capabilities = capabilitiesForHarness(agent.capabilities, harness);
      if (changed.has(agent.harnessId)) this.dependencies.disposeAgent(agent.id);
    }
    await this.writeAgentPatches();
    await this.dependencies.saveSettings();
    return this.harnessConfigurations;
  }

  private defaultAgents(): StoredAgent[] {
    return this.defaultTemplates().map((template) => this.definitionFromTemplate(template));
  }

  private writeAgentPatches(): Promise<void> {
    return this.dependencies.deepseekPatches.writeAll(this.agentDefinitions, (id: HarnessId) => this.harnesses.get(id));
  }
}
