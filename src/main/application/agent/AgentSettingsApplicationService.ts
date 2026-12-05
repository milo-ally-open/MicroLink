import type { ApplicationStateRepository, AgentSettingsSnapshot } from "../ports/ApplicationStateRepository";
import type { AgentId, AgentUpdate } from "../../../shared/contracts/agent";
import type { HarnessConfiguration, HarnessId, HarnessVerification } from "../../../shared/contracts/harness";
import { AGENT_CAPABILITY_OPTIONS, capabilityProfileOf } from "../../../shared/agentCapabilities.ts";
import { agentConfigurationSignature, capabilitiesForHarness, isAgentId, isCodexReasoningEffort, isReasoningEffort, normalizeAgentPermission, type AgentTemplate, type StoredAgent } from "../../domain/agent/AgentConfiguration.ts";
import { harnessSignature, normalizeHarnessList } from "../../domain/harness/HarnessConfiguration.ts";

export interface PreparedAgentConfiguration {
  agents: StoredAgent[];
  changedAgentIds: AgentId[];
}

/** Application boundary for durable Harness and Agent configuration. */
export class AgentSettingsApplicationService {
  private readonly repository: ApplicationStateRepository;

  constructor(repository: ApplicationStateRepository) { this.repository = repository; }

  load(): AgentSettingsSnapshot {
    return this.repository.loadAgentSettings();
  }

  save(settings: unknown, workspacePath: string): void {
    this.repository.saveAgentSettings(settings, workspacePath);
  }

  /** Validates user input and produces the next Agent settings without performing runtime side effects. */
  prepareConfiguration(input: {
    updates: AgentUpdate[];
    currentAgents: readonly StoredAgent[];
    harnesses: readonly HarnessConfiguration[];
    templates: readonly AgentTemplate[];
  }): PreparedAgentConfiguration {
    const { updates, currentAgents, harnesses, templates } = input;
    const harnessById = new Map(harnesses.map((harness) => [harness.id, harness]));
    if (!Array.isArray(updates) || updates.length > 32) throw new Error("Agent 数量须在 0 到 32 个之间。");
    if (new Set(updates.map((update) => update.id)).size !== updates.length) throw new Error("Agent ID 不能重复。");
    if (updates.filter((update) => update.isDefault).length > 1) throw new Error("只能设置一个默认 Agent。");
    for (const update of updates) {
      if (!isAgentId(update.id) || (update.harnessId !== "codex" && update.harnessId !== "deepseek")) throw new Error("Agent ID 或 Harness 关联无效。");
      const harness = harnessById.get(update.harnessId);
      if (!harness) throw new Error("Agent 关联的 Harness 配置不存在，请先保存 Harness 配置。");
      const profile = capabilityProfileOf(harness.capabilityProfile);
      if (typeof update.name !== "string" || !update.name.trim() || update.name.length > 60 || typeof update.role !== "string" || !update.role.trim() || update.role.length > 100 || typeof update.description !== "string" || update.description.length > 1000) throw new Error("Agent 名称、角色或简介格式无效。");
      if (update.instructions !== undefined && (typeof update.instructions !== "string" || update.instructions.length > 20000)) throw new Error("Agent 提示词必须是文本，最多 20000 个字符。");
      if (update.avatar !== undefined && (typeof update.avatar !== "string" || update.avatar.length > 1_500_000 || (update.avatar && !/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(update.avatar)))) throw new Error("Agent 头像格式无效或超过大小限制。");
      if (typeof update.model !== "string" || update.model.length > 180 || /[\r\n\0]/.test(update.model)) throw new Error("底层模型 ID 必须是单行文本，最多 180 个字符。");
      if (update.reasoningEffort !== undefined && (!isReasoningEffort(update.reasoningEffort) || (profile === "codex" && !isCodexReasoningEffort(update.reasoningEffort)))) throw new Error("推理档位无效。");
      if (update.permission !== undefined) {
        const permission = update.permission;
        if (!permission || !["read-only", "workspace-write", "danger-full-access"].includes(permission.mode) || (permission.codexMode !== undefined && !["ask", "auto", "full"].includes(permission.codexMode))) throw new Error("Agent 权限模式无效。");
        if (!Array.isArray(permission.readOnlyFolders) || permission.readOnlyFolders.length > 32 || permission.readOnlyFolders.some((folder) => typeof folder !== "string" || !folder.trim() || folder.length > 4096)) throw new Error("Agent 只读目录配置无效。");
      }
      if (update.capabilities !== undefined) {
        const allowed = AGENT_CAPABILITY_OPTIONS[profile];
        if (!update.capabilities || !["preset", "custom"].includes(update.capabilities.mode)) throw new Error("Agent 能力配置无效。");
        for (const category of ["tools", "mcpServers", "skills", "plugins"] as const) {
          const values = update.capabilities[category];
          const validIds = new Set(allowed[category].map(({ id }) => id));
          if (!Array.isArray(values) || values.length > 300 || values.some((id) => typeof id !== "string" || !validIds.has(id))) throw new Error(`Agent ${category} 配置包含不支持的选项。`);
        }
        const mcpTools = update.capabilities.mcpTools;
        if (!mcpTools || typeof mcpTools !== "object" || Array.isArray(mcpTools)) throw new Error("Agent MCP 工具配置无效。");
        for (const [serverId, values] of Object.entries(mcpTools)) {
          const server = allowed.mcpServers.find(({ id }) => id === serverId);
          const validToolIds = new Set(server?.tools?.map(({ id }) => id) ?? []);
          if (!server || !Array.isArray(values) || values.length > 300 || values.some((id) => typeof id !== "string" || !validToolIds.has(id))) throw new Error(`Agent MCP 服务器 ${serverId} 的工具配置包含不支持的选项。`);
        }
      }
    }

    const currentById = new Map(currentAgents.map((agent) => [agent.id, agent]));
    const nextById = new Map<AgentId, StoredAgent>();
    for (const update of updates) {
      const old = currentById.get(update.id);
      const harness = harnessById.get(update.harnessId)!;
      const base = templates.find((agent) => agent.id === update.id) ?? templates.find((agent) => agent.harnessId === harness.id);
      if (!base) throw new Error("缺少 Harness 的默认 Agent 模板。");
      nextById.set(update.id, {
        id: update.id,
        harnessId: update.harnessId,
        name: update.name.trim(),
        role: update.role.trim(),
        description: update.description,
        instructions: update.instructions ?? old?.instructions ?? base.instructions,
        avatar: update.avatar ?? old?.avatar ?? "",
        isDefault: Boolean(update.isDefault),
        model: update.model.trim(),
        reasoningEffort: update.reasoningEffort ?? old?.reasoningEffort ?? base.reasoningEffort ?? "",
        capabilities: capabilitiesForHarness(update.capabilities ?? old?.capabilities, harness),
        permission: normalizeAgentPermission(update.permission ?? old?.permission)
      });
    }
    const changedAgentIds = new Set<AgentId>();
    for (const [id, current] of currentById) {
      const next = nextById.get(id);
      if (!next) {
        changedAgentIds.add(id);
        continue;
      }
      const harness = harnessById.get(current.harnessId);
      const comparableCurrent = harness
        ? { ...current, capabilities: capabilitiesForHarness(current.capabilities, harness), permission: normalizeAgentPermission(current.permission) }
        : current;
      if (agentConfigurationSignature(comparableCurrent) !== agentConfigurationSignature(next)) changedAgentIds.add(id);
    }
    for (const [id, next] of nextById) if (!currentById.has(id)) changedAgentIds.add(id);
    return { agents: [...nextById.values()], changedAgentIds: [...changedAgentIds] };
  }

  /** Validates the fixed Harness set and identifies runtime connections affected by changes. */
  prepareHarnessConfiguration(input: {
    harnesses: unknown;
    currentHarnesses: readonly HarnessConfiguration[];
    agents: readonly StoredAgent[];
    verificationFor: (harness: HarnessConfiguration) => HarnessVerification | undefined;
  }): { harnesses: HarnessConfiguration[]; changedHarnessIds: HarnessId[] } {
    if (!Array.isArray(input.harnesses) || input.harnesses.length !== 2) throw new Error("Both Codex and DeepSeek connection configurations are required.");
    const normalized = normalizeHarnessList(input.harnesses).map((harness) => {
      const { verification: _rendererVerification, ...untrusted } = harness;
      const verification = input.verificationFor(untrusted);
      return verification ? { ...untrusted, verification } : untrusted;
    });
    if (normalized.length !== input.harnesses.length) throw new Error("Harness 配置格式无效，或存在重复的 ID。");
    const ids = new Set(normalized.map((harness) => harness.id));
    if (!ids.has("codex") || !ids.has("deepseek")) throw new Error("Only Codex and DeepSeek connections are supported.");
    for (const agent of input.agents) if (!ids.has(agent.harnessId)) throw new Error(`Harness 仍被 Agent「${agent.name}」使用。请先删除或迁移该 Agent。`);

    const previousById = new Map(input.currentHarnesses.map((harness) => [harness.id, harness]));
    const changedHarnessIds = new Set<HarnessId>();
    for (const harness of normalized) {
      const previous = previousById.get(harness.id);
      if (!previous || JSON.stringify(previous) !== JSON.stringify(harness)) changedHarnessIds.add(harness.id);
    }
    for (const id of previousById.keys()) if (!ids.has(id)) changedHarnessIds.add(id);
    return { harnesses: normalized, changedHarnessIds: [...changedHarnessIds] };
  }
}
