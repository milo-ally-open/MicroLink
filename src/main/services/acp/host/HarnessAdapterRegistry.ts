import type { HarnessAdapter, HarnessAdapterRegistryPort } from "../AcpContracts.ts";
import type { ResolvedHarnessLaunch } from "../../../../core/application/ports/HarnessInstallationPort.ts";
import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../../../shared/contracts/harness.ts";

/** Hosts registered Harness packages behind the application installation port. */
export class HarnessAdapterRegistry implements HarnessAdapterRegistryPort {
  private readonly adapters: ReadonlyMap<HarnessId, HarnessAdapter>;

  constructor(adapters: readonly HarnessAdapter[]) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.manifest.id, adapter]));
  }

  harnessIds(): readonly HarnessId[] { return [...this.adapters.keys()]; }

  async discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const adapter = this.adapters.get(harness.id);
    if (!adapter) return { id: harness.id, state: "unsupported", accountHomePath: "", accountHomeSource: "user-profile", signedIn: false, detail: `No Harness package is registered for ${harness.name}.` };
    return adapter.discover(harness);
  }

  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null {
    return this.adapters.get(harness.id)?.resolveAutomaticLaunch(harness, installation) ?? null;
  }
}
