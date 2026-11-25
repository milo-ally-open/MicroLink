import type { HarnessId, HarnessUsageSnapshot } from "../../../shared/types";
import type { NodeRuntime } from "../../utils/nodeRuntime";
import { CodexUsageAdapter, defaultCodexEntry } from "./CodexUsageAdapter";
import { DeepSeekUsageAdapter } from "./DeepSeekUsageAdapter";

export class HarnessUsageService {
  private readonly adapters: Record<HarnessId, { read: () => Promise<HarnessUsageSnapshot> }>;
  private readonly deepSeek: DeepSeekUsageAdapter;

  constructor(options: { userDataPath: string; runtime: NodeRuntime | null; adapterRoot: string; codexHomePath: string; codexTempPath: string; appRoot: string }) {
    this.deepSeek = new DeepSeekUsageAdapter(options.userDataPath);
    this.adapters = {
      codex: new CodexUsageAdapter(
        options.runtime,
        defaultCodexEntry(options.adapterRoot),
        options.codexHomePath,
        options.codexTempPath,
        options.appRoot
      ),
      deepseek: this.deepSeek
    };
  }

  read(harnessId: HarnessId): Promise<HarnessUsageSnapshot> {
    return this.adapters[harnessId].read();
  }

  hasDeepSeekApiKey(): boolean {
    return this.deepSeek.hasApiKey();
  }

  saveDeepSeekApiKey(apiKey: string): Promise<void> {
    return this.deepSeek.saveApiKey(apiKey);
  }
}
