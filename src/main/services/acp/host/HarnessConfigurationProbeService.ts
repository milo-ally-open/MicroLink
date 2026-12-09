import type { HarnessConfiguration, HarnessProbeReport, HarnessVerification } from "../../../../shared/contracts/harness.ts";
import type { StoredAgent } from "../../../../core/domain/agent/AgentConfiguration.ts";
import { harnessSignature, normalizeHarnessConfiguration, verificationFromReport } from "../../../../core/domain/harness/HarnessConfiguration.ts";
import { agentTemplateForHarness } from "./protocol/common/HarnessRegistry.ts";
import type { HarnessInstallationApplicationService } from "../../../../core/application/harness/HarnessInstallationApplicationService.ts";
import type { ResolvedHarnessLaunch } from "../../../../core/application/ports/HarnessInstallationPort.ts";
import type { NodeRuntime } from "../../../utils/nodeRuntime.ts";
import type { LaunchCommand } from "../../../utils/launchCommand.ts";
import { probeHarnessConfiguration } from "./protocol/common/HarnessProbe.ts";
import type { DeepSeekPatches } from "../dsh/configuration/dshPatches.ts";
import type { HarnessLaunchService } from "./HarnessLaunchService.ts";

const PROBE_RESULT_TTL_MS = 30 * 60 * 1000;

/** Owns Harness connectivity probes and their short-lived verification cache. */
export class HarnessConfigurationProbeService {
  private readonly results = new Map<string, { verification: HarnessVerification; at: number }>();

  constructor(private readonly dependencies: {
    installations: HarnessInstallationApplicationService;
    runtime: NodeRuntime | null;
    deepseekPatches: DeepSeekPatches;
    launch: HarnessLaunchService;
    workspacePath: () => string;
    getHarness: (id: HarnessConfiguration["id"]) => HarnessConfiguration | undefined;
    saveVerifiedHarness: (harness: HarnessConfiguration) => Promise<void>;
  }) {}

  async test(value: HarnessConfiguration): Promise<HarnessProbeReport> {
    const harness = normalizeHarnessConfiguration(value);
    if (!harness) throw new Error("Harness 配置格式无效。");
    const template = agentTemplateForHarness(harness);
    const { harnessName: _harnessName, harnessProfile: _harnessProfile, ...agent } = template;
    const storedAgent: StoredAgent = agent;
    const effectiveHarness = { ...harness, args: this.dependencies.deepseekPatches.effectiveArgs(storedAgent, harness) };
    let launchOverride: LaunchCommand | undefined;
    let reportExecutable: string | undefined;
    let resolvedLaunch: ResolvedHarnessLaunch | undefined;
    if (harness.launchMode === "auto") {
      const resolved = await this.dependencies.installations.resolve(effectiveHarness);
      if (!resolved.launch) {
        return {
          ok: false,
          checkedAt: Date.now(),
          durationMs: 0,
          error: {
            code: resolved.installation.state === "bridgeMissing" ? "missing-bridge" : resolved.installation.state === "unsupported" ? "unsupported-version" : "missing-harness",
            message: resolved.installation.detail || `The local ${harness.name} installation is not available.`,
            nextStep: `Install ${harness.name} or select its executable in manual connection mode.`
          }
        };
      }
      resolvedLaunch = resolved.launch;
      reportExecutable = resolved.installation.executablePath;
      launchOverride = {
        command: resolved.launch.command,
        args: [...resolved.launch.args],
        ...(resolved.launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
        ...(resolved.launch.env ? { env: { ...resolved.launch.env } } : {})
      };
    }
    const report = await probeHarnessConfiguration({
      harness: effectiveHarness,
      ...(launchOverride ? { launchOverride, reportExecutable } : {}),
      workspace: this.dependencies.workspacePath(),
      searchDirectories: this.dependencies.launch.searchDirectories(),
      nodeRuntimePath: this.dependencies.runtime?.path ?? null,
      environment: this.dependencies.launch.environmentForHarness(harness)
    });
    const signature = this.signatureFor(harness, resolvedLaunch);
    const verification = verificationFromReport(report, signature);
    this.results.set(signature, { verification, at: Date.now() });
    if (this.results.size > 32) {
      const oldest = [...this.results.entries()].sort((left, right) => left[1].at - right[1].at)[0];
      if (oldest) this.results.delete(oldest[0]);
    }
    const saved = this.dependencies.getHarness(harness.id);
    if (saved && this.signatureFor(saved) === signature) {
      await this.dependencies.saveVerifiedHarness({ ...saved, verification });
    }
    return report;
  }

  verificationFor(harness: HarnessConfiguration): HarnessVerification | undefined {
    const signature = this.signatureFor(harness);
    const cached = this.results.get(signature);
    if (cached && Date.now() - cached.at <= PROBE_RESULT_TTL_MS) return cached.verification;
    const previous = this.dependencies.getHarness(harness.id);
    if (previous?.verification && this.signatureFor(previous) === signature) return previous.verification;
    return undefined;
  }

  signatureFor(harness: HarnessConfiguration, resolved?: ResolvedHarnessLaunch): string {
    const automatic = harness.launchMode === "auto" ? this.dependencies.installations.resolveCached(harness) : null;
    const launch = resolved ?? automatic?.launch;
    const installation = automatic?.installation ?? this.dependencies.installations.get(harness.id);
    return harnessSignature(harness, launch ? {
      command: launch.command,
      args: harness.args,
      executablePath: installation?.executablePath ?? launch.executablePath,
      version: installation?.version ?? launch.version
    } : undefined);
  }
}
