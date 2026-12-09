import type { HarnessInstallationPort, ResolvedHarnessLaunch } from "../../../core/application/ports/HarnessInstallationPort.ts";
import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../../shared/contracts/harness.ts";

/** A provider module that owns one Harness's installation and automatic launch behavior. */
export interface HarnessAdapter {
  readonly id: HarnessId;
  discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo>;
  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null;
}

/** Hosts the two bundled Harness adapters behind the application port. */
export class HarnessAdapterRegistry implements HarnessInstallationPort {
  private readonly adapters: ReadonlyMap<HarnessId, HarnessAdapter>;

  constructor(adapters: readonly HarnessAdapter[]) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  }

  harnessIds(): readonly HarnessId[] { return [...this.adapters.keys()]; }

  async discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const adapter = this.adapters.get(harness.id);
    if (!adapter) return { id: harness.id, state: "unsupported", accountHomePath: "", accountHomeSource: "user-profile", signedIn: false, detail: `No adapter is registered for ${harness.name}.` };
    return adapter.discover(harness);
  }

  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null {
    return this.adapters.get(harness.id)?.resolveAutomaticLaunch(harness, installation) ?? null;
  }
}
