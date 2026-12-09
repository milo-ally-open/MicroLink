import { existsSync } from "node:fs";
import path from "node:path";
import type { AgentConfiguration } from "../../../../shared/contracts/agent.ts";
import type { HarnessConfiguration, HarnessId } from "../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../shared/agentCapabilities.ts";
import type { NodeRuntime } from "../../../utils/nodeRuntime.ts";
import { buildLaunchCommand, harnessSearchDirectories, type LaunchCommand } from "../../../utils/launchCommand.ts";
import { resolveCodexHome } from "../codex/index.ts";
import { resolveDshAccountHome, type DeepSeekPatches } from "../dsh/index.ts";
import type { StoredAgent } from "../../../../core/domain/agent/AgentConfiguration.ts";
import type { HarnessInstallationApplicationService } from "../../../../core/application/harness/HarnessInstallationApplicationService.ts";
import type { WorkspaceService } from "../../workspace/index.ts";
import { buildHarnessEnvironment } from "./protocol/common/harnessEnvironment.ts";

export type AgentDefinition = StoredAgent;

export interface HarnessLaunchInspection {
  launch: LaunchCommand | null;
  executablePath: string | null;
  error: string;
  harness: HarnessConfiguration | null;
}

/** Resolves Harness executables and process environments for ACP operations. */
export class HarnessLaunchService {
  constructor(private readonly dependencies: {
    applicationRoot: string;
    userDataPath: string;
    codexHomePath: string;
    codexTempPath: string;
    defaultDshHomePath: string;
    runtime: NodeRuntime | null;
    installations: HarnessInstallationApplicationService;
    deepseekPatches: DeepSeekPatches;
    getHarness: (id: HarnessId) => HarnessConfiguration | undefined;
  }) {}

  searchDirectories(): string[] {
    return harnessSearchDirectories([
      ...(this.dependencies.runtime ? [path.dirname(this.dependencies.runtime.path)] : [])
    ]);
  }

  inspect(
    agent: AgentDefinition,
    harness: HarnessConfiguration | null = this.dependencies.getHarness(agent.harnessId) ?? null,
    session?: { roomId: string; workspace: WorkspaceService }
  ): HarnessLaunchInspection {
    if (!harness) {
      return { launch: null, executablePath: null, harness: null, error: `找不到 Agent「${agent.name}」所属的 Harness 配置。请重新创建 Harness，或删除这个 Agent。` };
    }
    if (harness.cwd && !existsSync(harness.cwd)) {
      return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」的工作目录不存在：${harness.cwd}` };
    }
    if (harness.launchMode === "manual" && /^node(?:\.exe)?$/i.test(harness.command.trim())) {
      const entry = harness.args[0];
      if (!entry) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」以 node 启动，但没有提供入口脚本参数。` };
      }
      if (path.isAbsolute(entry) && !existsSync(entry)) {
        return { launch: null, executablePath: null, harness, error: `Harness「${harness.name}」的入口脚本不存在：${entry}` };
      }
    }

    const effectiveHarness = { ...harness, args: this.dependencies.deepseekPatches.effectiveArgs(agent, harness, session) };
    if (harness.launchMode === "auto") {
      const resolved = this.dependencies.installations.resolveCached(effectiveHarness);
      if (!resolved.launch) {
        return {
          launch: null,
          executablePath: null,
          harness,
          error: resolved.installation?.detail || `The local ${harness.name} installation has not been found.`
        };
      }
      const launch: LaunchCommand = {
        command: resolved.launch.command,
        args: [...resolved.launch.args],
        ...(resolved.launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        ...(resolved.launch.env ? { env: { ...resolved.launch.env } } : {})
      };
      if (harness.cwd) launch.cwd = harness.cwd;
      return { launch, executablePath: resolved.launch.executablePath, error: "", harness };
    }

    const resolution = buildLaunchCommand(effectiveHarness, {
      searchDirectories: this.searchDirectories(),
      baseDirectory: harness.cwd || this.dependencies.applicationRoot,
      nodeRuntimePath: this.dependencies.runtime?.path ?? null
    });
    if (resolution.launch && harness.cwd) resolution.launch.cwd = harness.cwd;
    return { ...resolution, harness };
  }

  requireLaunch(agent: AgentDefinition, session?: { roomId: string; workspace: WorkspaceService }): { launch: LaunchCommand; environment: NodeJS.ProcessEnv } {
    const { launch, error } = this.inspect(agent, undefined, session);
    if (!launch) throw new Error(error || "Agent 尚未配置。");
    return { launch, environment: this.environmentForAgent(agent) };
  }

  environmentForAgent(agent: AgentDefinition): NodeJS.ProcessEnv {
    return this.environmentForHarness(this.dependencies.getHarness(agent.harnessId), agent);
  }

  environmentForHarness(
    harness: HarnessConfiguration | undefined,
    agent?: Partial<Pick<AgentDefinition, "model" | "reasoningEffort" | "capabilities" | "permission">>
  ): NodeJS.ProcessEnv {
    const environment = buildHarnessEnvironment(harness, agent, {
      runtimePath: this.dependencies.runtime?.path ?? null,
      codexHomePath: harness ? resolveCodexHome(harness, this.dependencies.userDataPath).path : this.dependencies.codexHomePath,
      codexTempPath: this.dependencies.codexTempPath,
      defaultDshHomePath: harness ? resolveDshAccountHome(harness, this.dependencies.userDataPath).path : this.dependencies.defaultDshHomePath
    });
    if (harness?.id === "codex" && !environment.CODEX_PATH) {
      const installation = this.dependencies.installations.get("codex");
      if (installation?.executablePath) environment.CODEX_PATH = installation.executablePath;
    }
    return environment;
  }
}

export function configuredAgent(agent: AgentDefinition, harness: HarnessConfiguration | undefined, launch: HarnessLaunchInspection): AgentConfiguration {
  return {
    ...agent,
    harnessName: harness?.name ?? agent.harnessId,
    harnessProfile: capabilityProfileOf(harness?.capabilityProfile),
    configured: !launch.error,
    setupHint: launch.error
  };
}
