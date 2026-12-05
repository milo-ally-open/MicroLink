import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../../shared/contracts/harness";

export interface ResolvedHarnessLaunch {
  command: string;
  args: string[];
  windowsVerbatimArguments?: boolean;
  executablePath: string;
  version?: string;
  env?: NodeJS.ProcessEnv;
}

/** Platform-specific discovery and provisioning boundary for installed Harnesses. */
export interface HarnessInstallationPort {
  discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo>;
  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null;
  harnessIds(): readonly HarnessId[];
}
