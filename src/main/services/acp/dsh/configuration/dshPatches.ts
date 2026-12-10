import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { HarnessConfiguration, HarnessId } from "../../../../../shared/contracts/harness.ts";
import { capabilityProfileOf } from "../../../../../shared/agentCapabilities.ts";
import type { WorkspaceService } from "../../../workspace/WorkspaceService.ts";
import type { StoredAgent } from "../../../../../core/domain/agent/AgentConfiguration.ts";

export interface DeepSeekPatchOptions {
  userDataPath: string;
  /** The bundled ACP profile template VibeStudio rewrites per Agent. */
  templatePath: string;
  /** The capability-policy module the generated patch mounts. */
  capabilityPolicyPath: string;
}

/**
 * dsh reads a `--patch` overlay for the ACP profile. VibeStudio generates one per
 * Agent so the model and capability switches on the card reach the process
 * without rewriting the Harness's own profile.
 */
export class DeepSeekPatches {
  constructor(private readonly options: DeepSeekPatchOptions) {}

  /** The patch file an Agent's own settings are written to. */
  pathFor(agentId: string): string {
    return path.join(this.options.userDataPath, `dsh-acp-${agentId}.user.patch.yml`);
  }

  /**
   * Applies the optional vendor launch customization advertised by a capability
   * profile. Everything else comes from the Harness configuration itself.
   */
  effectiveArgs(agent: StoredAgent, harness: HarnessConfiguration, session?: { roomId: string; workspace: WorkspaceService }): string[] {
    const args = [...harness.args];
    if (capabilityProfileOf(harness.capabilityProfile) !== "deepseek") return args;
    if (!args.includes("--profile")) return args;
    const patchPath = session ? this.writeSessionPatch(agent, session.workspace, session.roomId) : this.pathFor(agent.id);
    // Only reference a patch file VibeStudio actually generated for this agent.
    // A user-provided --patch value stays untouched.
    if (!existsSync(patchPath)) return args;
    const index = args.indexOf("--patch");
    if (index >= 0 && index + 1 < args.length) args[index + 1] = patchPath;
    else args.push("--patch", patchPath);
    return args;
  }

  /** Writes the per-Agent patch for every DeepSeek Harness that uses `--profile`. */
  async writeAll(agents: Iterable<StoredAgent>, harnessFor: (harnessId: HarnessId) => HarnessConfiguration | undefined): Promise<void> {
    const targets = [...agents].filter((agent) => {
      const harness = harnessFor(agent.harnessId);
      return capabilityProfileOf(harness?.capabilityProfile) === "deepseek" && Boolean(harness?.args.includes("--profile"));
    });
    if (!targets.length) return;
    let template: string;
    try {
      template = await readFile(this.options.templatePath, "utf8");
    } catch {
      // Without the bundled template the Harness owns its own profile config, and
      // VibeStudio must not invent a patch file it cannot validate.
      return;
    }
    if (!/^\s+model:\s*.+$/m.test(template)) return;
    for (const agent of targets) {
      const requestedModel = agent.model.trim();
      let patch = requestedModel
        ? template.replace(/^(\s+model:\s*).+$/m, (_line, prefix: string) => `${prefix}${JSON.stringify(requestedModel)}`)
        : template;
      const capabilities = agent.capabilities;
      if (capabilities?.mode === "custom") {
        patch += `\n- insert:\n    - id: vibestudio-agent-capability-policy\n      name: ${JSON.stringify(this.options.capabilityPolicyPath)}\n`;
        if (!capabilities.skills.includes("skills")) {
          patch += "- id: skill\n  disabled: true\n- id: skill-filesystem\n  disabled: true\n- id: tool-skill\n  disabled: true\n- id: upstream-skills\n  disabled: true\n";
        }
      }
      await writeFile(this.pathFor(agent.id), patch, "utf8");
    }
  }

  /**
   * dsh's own `workspace-write` grants the session cwd plus
   * `sandbox-policy.additionalWritableRoots`. Writing that list per session is
   * what turns "workspace folders" into per-directory write permissions.
   */
  private writeSessionPatch(agent: StoredAgent, workspace: WorkspaceService, roomId: string): string {
    const basePath = this.pathFor(agent.id);
    if (!existsSync(basePath)) return basePath;
    const permission = agent.permission ?? { mode: "workspace-write" as const, readOnlyFolders: [] };
    const primary = path.resolve(workspace.path);
    const readOnly = new Set(permission.readOnlyFolders.map((folder) => path.resolve(folder)));
    const extraRoots = workspace.paths
      .map((folder) => path.resolve(folder))
      .filter((folder) => folder !== primary && !readOnly.has(folder));
    if (permission.mode !== "workspace-write" || !extraRoots.length) return basePath;
    const patch = readFileSync(basePath, "utf8").trimEnd() +
      `\n- id: sandbox-policy\n  config:\n    additionalWritableRoots:\n${extraRoots.map((folder) => `      - ${JSON.stringify(folder)}`).join("\n")}\n`;
    const sessionPath = path.join(this.options.userDataPath, `dsh-acp-${agent.id}-${roomId}.user.patch.yml`);
    writeFileSync(sessionPath, patch, "utf8");
    return sessionPath;
  }
}
