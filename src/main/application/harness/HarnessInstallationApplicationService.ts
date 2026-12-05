import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../../shared/contracts/harness";
import type { HarnessInstallationPort, ResolvedHarnessLaunch } from "../ports/HarnessInstallationPort";

function cloneInstallation(value: HarnessInstallationInfo): HarnessInstallationInfo {
  return { ...value, ...(value.launchArgs ? { launchArgs: [...value.launchArgs] } : {}) };
}

/** Application use cases for discovery, launch resolution, and ACP bridge provisioning. */
export class HarnessInstallationApplicationService {
  private readonly installations = new Map<HarnessId, HarnessInstallationInfo>();

  constructor(private readonly provider: HarnessInstallationPort) {}

  async refresh(harnesses: readonly HarnessConfiguration[]): Promise<HarnessInstallationInfo[]> {
    const results = await Promise.all(harnesses.map((harness) => this.provider.discover(harness)));
    for (const result of results) this.installations.set(result.id, result);
    return this.list();
  }

  async refreshOne(harness: HarnessConfiguration): Promise<HarnessInstallationInfo> {
    const installation = await this.provider.discover(harness);
    this.installations.set(harness.id, installation);
    return cloneInstallation(installation);
  }

  list(): HarnessInstallationInfo[] {
    return this.provider.harnessIds()
      .map((id) => this.installations.get(id))
      .filter((value): value is HarnessInstallationInfo => Boolean(value))
      .map(cloneInstallation);
  }

  get(id: HarnessId): HarnessInstallationInfo | undefined {
    const value = this.installations.get(id);
    return value ? cloneInstallation(value) : undefined;
  }

  resolveCached(harness: HarnessConfiguration): { installation: HarnessInstallationInfo | undefined; launch: ResolvedHarnessLaunch | null } {
    const installation = this.installations.get(harness.id);
    if (!installation) return { installation: undefined, launch: null };
    if (harness.launchMode === "manual") {
      const executablePath = harness.command.trim();
      return {
        installation: cloneInstallation({ ...installation, state: executablePath ? "ready" : "missing", source: "manual", launchCommand: harness.command, launchArgs: harness.args }),
        launch: executablePath ? { command: harness.command, args: [...harness.args], executablePath } : null
      };
    }
    return {
      installation: cloneInstallation(installation),
      launch: this.provider.resolveAutomaticLaunch(harness, installation)
    };
  }

  async resolve(harness: HarnessConfiguration): Promise<{ installation: HarnessInstallationInfo; launch: ResolvedHarnessLaunch | null }> {
    const installation = await this.refreshOne(harness);
    if (harness.launchMode === "manual") {
      const executablePath = harness.command.trim();
      return {
        installation,
        launch: executablePath ? { command: harness.command, args: [...harness.args], executablePath } : null
      };
    }
    return {
      installation: cloneInstallation(installation),
      launch: this.provider.resolveAutomaticLaunch(harness, installation)
    };
  }

}
