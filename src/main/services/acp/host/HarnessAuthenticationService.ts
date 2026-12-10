import { randomUUID } from "node:crypto";
import type { CoreEvent } from "../../../../shared/contracts/events.ts";
import type { AgentConfiguration } from "../../../../shared/contracts/agent.ts";
import type { CodexLoginStartResult, CodexLoginState, DeepSeekLoginStartResult, DeepSeekLoginState, HarnessCapabilityProfile, HarnessConfiguration, HarnessId } from "../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities.ts";
import type { PermissionRequestPort } from "../../../../core/application/ports/PermissionRequestPort.ts";
import { agentTemplateForHarness, type StoredAgent } from "./protocol/common/HarnessRegistry.ts";
import { AcpConnection } from "./protocol/common/AcpConnection.ts";
import { AcpMethodAuthenticationProvider, AgentAuthenticationManager } from "./protocol/common/AgentAuthenticationManager.ts";
import { CodexLoginService } from "../codex/index.ts";
import { DeepSeekLoginService, type DeepSeekPatches } from "../dsh/index.ts";
import type { AgentToolServerPort } from "../../../../core/application/ports/AgentToolServerPort.ts";
import type { WorkspaceService } from "../../workspace/index.ts";
import type { HarnessLaunchService } from "./HarnessLaunchService.ts";
import type { HarnessInstallationApplicationService } from "../../../../core/application/harness/HarnessInstallationApplicationService.ts";
import type { LaunchCommand } from "../../../utils/launchCommand.ts";

/** Owns account login and OAuth flows associated with configured Harnesses. */
export class HarnessAuthenticationService {
  private readonly authentication = new AgentAuthenticationManager();

  constructor(private readonly dependencies: {
    getHarness: (id: HarnessId) => HarnessConfiguration | undefined;
    getAgent: (id: string) => AgentConfiguration | undefined;
    getAgentDefinition: (id: string) => StoredAgent | undefined;
    getWorkspace: () => WorkspaceService;
    permissions: PermissionRequestPort;
    communication: AgentToolServerPort;
    emit: (event: CoreEvent) => void;
    openExternal: (url: string) => Promise<void>;
    launch: HarnessLaunchService;
    installations: HarnessInstallationApplicationService;
    deepseekPatches: DeepSeekPatches;
    deepSeekLogin: DeepSeekLoginService;
    codexLogin: CodexLoginService;
  }) {}

  async authenticateAgent(agentId: string): Promise<void> {
    const definition = this.dependencies.getAgentDefinition(agentId);
    const agent = this.dependencies.getAgent(agentId);
    if (!definition || !agent) throw new Error("找不到该 Agent。");
    if (agent.harnessProfile !== "codex") throw new Error("该 Harness 不需要在VibeStudio中进行 OAuth 登录。");
    await this.authenticateDefinition(definition, agent, agent.harnessId);
  }

  async authenticateHarness(harnessId: HarnessId): Promise<void> {
    const harness = this.dependencies.getHarness(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== "codex") throw new Error("该 Harness 不需要在VibeStudio中进行 OAuth 登录。");
    const template = agentTemplateForHarness(harness);
    const { harnessName: _harnessName, harnessProfile: _harnessProfile, ...definition } = template;
    await this.authenticateDefinition(definition, this.configuredAgent(definition, harness), harness.id);
  }

  private async authenticateDefinition(definition: StoredAgent, agent: AgentConfiguration, harnessId: HarnessId): Promise<void> {
    if (!agent.configured) throw new Error(agent.setupHint || "Harness 尚未配置。");
    const { launch, environment } = this.dependencies.launch.requireLaunch(definition);
    const key = `auth-${definition.id}`;
    this.authentication.register(key, new AcpMethodAuthenticationProvider("chat-gpt-device-code", () =>
      this.createAuthenticationConnection(agent, launch, environment, harnessId)));
    await this.authentication.authenticate(key);
  }

  private createAuthenticationConnection(agent: AgentConfiguration, launch: LaunchCommand, environment: NodeJS.ProcessEnv, harnessId?: HarnessId): AcpConnection {
    return new AcpConnection(
      agent,
      `auth-${randomUUID()}`,
      launch,
      this.dependencies.getWorkspace(),
      this.dependencies.permissions,
      this.dependencies.communication,
      (event) => {
        if (event.type === "auth_url") this.dependencies.emit(harnessId ? { ...event, harnessId } : event);
      },
      environment,
      this.dependencies.openExternal
    );
  }

  async startDeepSeekLogin(harnessId: HarnessId): Promise<DeepSeekLoginStartResult> {
    const harness = this.requireProfile(harnessId, "deepseek", "只有 DeepSeek Harness 使用 DeepSeek 登录。");
    if (harness.launchMode !== "auto") return this.dependencies.deepSeekLogin.start(harness);
    const resolved = this.dependencies.installations.resolveCached(harness);
    if (!resolved.launch || !resolved.installation?.executablePath) {
      throw new Error(resolved.installation?.detail || "DeepSeek Harness was not found on this device.");
    }
    const template = agentTemplateForHarness(harness);
    const { harnessName: _harnessName, harnessProfile: _harnessProfile, ...definition } = template;
    return this.dependencies.deepSeekLogin.start({
      ...harness,
      launchMode: "manual",
      command: resolved.installation.executablePath,
      args: this.dependencies.deepseekPatches.effectiveArgs(definition, harness)
    });
  }

  getDeepSeekLoginState(harnessId: HarnessId): DeepSeekLoginState {
    return this.dependencies.deepSeekLogin.state(this.dependencies.getHarness(harnessId));
  }

  cancelDeepSeekLogin(harnessId: HarnessId): void { this.dependencies.deepSeekLogin.cancel(harnessId); }

  startCodexLogin(harnessId: HarnessId): Promise<CodexLoginStartResult> {
    return this.dependencies.codexLogin.start(this.requireProfile(harnessId, "codex", "只有 Codex Harness 使用 Codex 登录。"));
  }

  getCodexLoginState(harnessId: HarnessId): CodexLoginState {
    return this.dependencies.codexLogin.state(this.dependencies.getHarness(harnessId));
  }

  cancelCodexLogin(harnessId: HarnessId): void { this.dependencies.codexLogin.cancel(harnessId); }

  cancelLogins(harnessId: HarnessId): void {
    this.dependencies.deepSeekLogin.cancel(harnessId);
    this.dependencies.codexLogin.cancel(harnessId);
  }

  dispose(): void {
    this.dependencies.deepSeekLogin.dispose();
    this.dependencies.codexLogin.dispose();
  }

  private requireProfile(harnessId: HarnessId, profile: HarnessCapabilityProfile, mismatch: string): HarnessConfiguration {
    const harness = this.dependencies.getHarness(harnessId);
    if (!harness) throw new Error("找不到该 Harness 配置。");
    if (capabilityProfileOf(harness.capabilityProfile) !== profile) throw new Error(mismatch);
    return harness;
  }

  private configuredAgent(definition: StoredAgent, harness: HarnessConfiguration): AgentConfiguration {
    const inspection = this.dependencies.launch.inspect(definition, harness);
    return {
      ...definition,
      harnessName: harness.name,
      harnessProfile: capabilityProfileOf(harness.capabilityProfile),
      configured: !inspection.error,
      setupHint: inspection.error
    };
  }
}
