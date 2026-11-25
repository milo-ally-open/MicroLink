import type { HarnessId, HarnessUsageSnapshot } from "../../../shared/types";
import type { NodeRuntime } from "../../utils/nodeRuntime";
import { CodexUsageAdapter, defaultCodexEntry } from "./codex/CodexUsageAdapter";
import { DeepSeekUsageAdapter } from "./dsh/DeepSeekUsageAdapter";

export class HarnessUsageService {
  private readonly adapters: Record<string, { read: () => Promise<HarnessUsageSnapshot> }>;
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
    const adapter = this.adapters[harnessId];
    // Only capability profiles with a usage adapter report usage; a user-defined
    // Harness id must never dereference an adapter that does not exist.
    return adapter ? adapter.read() : Promise.resolve({ harnessId, status: "notSupported", checkedAt: Date.now() });
  }

  hasDeepSeekApiKey(): boolean {
    return this.deepSeek.hasApiKey();
  }

  saveDeepSeekApiKey(apiKey: string): Promise<void> {
    return this.deepSeek.saveApiKey(apiKey);
  }
}
