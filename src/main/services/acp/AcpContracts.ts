import type { HarnessConfiguration, HarnessId, HarnessInstallationInfo } from "../../../shared/contracts/harness.ts";
import type { HarnessInstallationPort, ResolvedHarnessLaunch } from "../../../core/application/ports/HarnessInstallationPort.ts";

/** Public identity declared by a self-contained Harness package. */
export interface HarnessPluginManifest {
  id: HarnessId;
  name: string;
  version: string;
  description: string;
  capabilities: readonly ("installation" | "runtime" | "authentication" | "skills" | "configuration")[];
}

/** Boundary implemented by one Harness package and consumed by the ACP Host. */
export interface HarnessAdapter {
  readonly manifest: HarnessPluginManifest;
  discover(harness: HarnessConfiguration): Promise<HarnessInstallationInfo>;
  resolveAutomaticLaunch(harness: HarnessConfiguration, installation: HarnessInstallationInfo): ResolvedHarnessLaunch | null;
}

/** Application-facing registry contract for the ACP Host. */
export interface HarnessAdapterRegistryPort extends HarnessInstallationPort {}
