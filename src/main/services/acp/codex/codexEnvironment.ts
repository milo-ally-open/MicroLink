import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { AgentCapabilitySettings, AgentPermissionProfile, ReasoningEffort } from "../../../../shared/types";

/** The per-Agent settings Codex turns into its own environment. */
export interface CodexEnvironmentAgent {
  model?: string;
  reasoningEffort?: ReasoningEffort;
  capabilities?: AgentCapabilitySettings;
  permission?: AgentPermissionProfile;
}

/**
 * Applies Codex's isolated home, its model/capability configuration and CLI
 * discovery. `environment` is mutated in place and already holds the Harness
 * configuration and merged PATH.
 */
export function applyCodexEnvironment(environment: NodeJS.ProcessEnv, agent: CodexEnvironmentAgent | undefined, paths: { homePath: string; tempPath: string }): void {
  environment.CODEX_HOME = environment.CODEX_HOME || paths.homePath;
  environment.TEMP = environment.TEMP || paths.tempPath;
  environment.TMP = environment.TMP || paths.tempPath;
  environment.TMPDIR = environment.TMPDIR || paths.tempPath;

  // codex-acp reads INITIAL_AGENT_MODE when creating each ACP session. Its
  // workspace-write/read-only modes use on-request approval; full access maps
  // to the adapter's explicitly unrestricted mode.
  const codexMode = agent?.permission?.codexMode ?? (agent?.permission?.mode === "danger-full-access" ? "full" : "ask");
  environment.INITIAL_AGENT_MODE = codexMode === "auto" ? "agent" : codexMode === "full" ? "agent-full-access" : "workspace-write";

  const model = (agent?.model ?? "").trim();
  const reasoningEffort = agent?.reasoningEffort ?? "";
  if (model || reasoningEffort || agent?.capabilities?.mode === "custom") {
    let config: Record<string, unknown> = {};
    if (environment.CODEX_CONFIG) {
      try {
        const parsed = JSON.parse(environment.CODEX_CONFIG);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("CODEX_CONFIG 须为 JSON 对象。");
        config = parsed as Record<string, unknown>;
      } catch {
        throw new Error("Codex 的 CODEX_CONFIG 不是有效 JSON，无法合并模型设置。");
      }
    }
    const capabilities = agent?.capabilities;
    const skills = config.skills && typeof config.skills === "object" ? config.skills as Record<string, any> : {};
    const bundled = skills.bundled && typeof skills.bundled === "object" ? skills.bundled as Record<string, unknown> : {};
    const plugins = config.plugins && typeof config.plugins === "object" ? config.plugins as Record<string, any> : {};
    const defaultPlugin = plugins._default && typeof plugins._default === "object" ? plugins._default as Record<string, unknown> : {};
    const pluginsEnabled = capabilities?.plugins.includes("installed") ?? true;
    const configuredPlugins = Object.fromEntries(Object.entries(plugins).map(([pluginId, settings]) => [
      pluginId,
      pluginId === "_default" || !settings || typeof settings !== "object"
        ? settings
        : { ...(settings as Record<string, unknown>), enabled: pluginsEnabled }
    ]));
    environment.CODEX_CONFIG = JSON.stringify({
      ...config,
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { model_reasoning_effort: reasoningEffort } : {}),
      ...(capabilities?.mode === "custom" ? {
        skills: {
          ...skills,
          bundled: { ...bundled, enabled: capabilities.skills.includes("bundled") }
        },
        plugins: { ...configuredPlugins, _default: { ...defaultPlugin, enabled: pluginsEnabled } }
      } : {})
    });
  }

  if (!environment.CODEX_PATH) environment.CODEX_PATH = discoverCodexPath(environment.PATH ?? environment.Path ?? "");
}

/** Codex is resolved from the merged PATH; the adapter normally ships its own copy. */
function discoverCodexPath(searchPath: string): string {
  const names = process.platform === "win32" ? ["codex.exe", "codex.cmd", "codex.bat"] : ["codex"];
  for (const directory of searchPath.split(path.delimiter)) {
    const match = names.map((name) => path.join(directory, name)).find((candidate) => existsSync(candidate));
    if (match) return match;
  }
  return process.platform === "win32" ? windowsStoreCodex() : "";
}

/** The Store build of Codex is not on PATH; ask Windows for its install folder. */
function windowsStoreCodex(): string {
  const windowsRoot = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
  const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const query = "$app = Get-AppxPackage -Name 'OpenAI.Codex*' | Sort-Object Version -Descending | Select-Object -First 1; if ($app) { Join-Path $app.InstallLocation 'app\\resources\\codex.exe' }";
  const result = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", query], { encoding: "utf8", timeout: 10000, windowsHide: true });
  const executable = result.stdout?.trim();
  return result.status === 0 && executable && existsSync(executable) ? executable : "";
}
