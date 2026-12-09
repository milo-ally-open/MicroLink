import type { HarnessConfiguration, HarnessUsageSnapshot } from "../../../../../shared/contracts/harness";
import type { NodeRuntime } from "../../../../utils/nodeRuntime";
import { CodexUsageAdapter } from "../../codex/usage/CodexUsageAdapter.ts";
import { DeepSeekUsageAdapter } from "../../dsh/usage/DeepSeekUsageAdapter.ts";

export class HarnessUsageService {
  private readonly codex: CodexUsageAdapter;
  private readonly deepSeek: DeepSeekUsageAdapter;

  constructor(options: {
    userDataPath: string;
    runtime: NodeRuntime | null;
    codexHomePath: string;
    codexTempPath: string;
    appRoot: string;
    searchDirectories: () => string[];
    environmentFor: (harness: HarnessConfiguration) => NodeJS.ProcessEnv;
  }) {
    this.deepSeek = new DeepSeekUsageAdapter(options.userDataPath);
    this.codex = new CodexUsageAdapter(
      options.runtime,
      options.codexHomePath,
      options.codexTempPath,
      options.appRoot,
      options.searchDirectories,
      options.environmentFor
    );
  }

  read(harness: HarnessConfiguration): Promise<HarnessUsageSnapshot> {
    if (harness.capabilityProfile === "codex") return this.codex.read(harness);
    if (harness.capabilityProfile === "deepseek") return this.deepSeek.read();
    return Promise.resolve({ harnessId: harness.id, status: "notSupported", checkedAt: Date.now() });
  }

  hasDeepSeekApiKey(): boolean {
    return this.deepSeek.hasApiKey();
  }

  saveDeepSeekApiKey(apiKey: string): Promise<void> {
    return this.deepSeek.saveApiKey(apiKey);
  }
}
