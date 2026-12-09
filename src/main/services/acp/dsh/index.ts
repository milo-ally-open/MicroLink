export { dshHarnessManifest } from "./manifest.ts";
export { DshHarnessAdapter } from "./installation/DshHarnessAdapter.ts";
export type { DshHarnessAdapterOptions } from "./installation/DshHarnessAdapter.ts";
import { DshHarnessAdapter, type DshHarnessAdapterOptions } from "./installation/DshHarnessAdapter.ts";
export function registerDshHarness(options: DshHarnessAdapterOptions): DshHarnessAdapter {
  return new DshHarnessAdapter(options);
}
export { DeepSeekLoginService } from "./authentication/DeepSeekLoginService.ts";
export { resolveDshAccountHome, resolveHarnessDshHome } from "./authentication/dshAccountHome.ts";
export { applyDeepSeekEnvironment } from "./runtime/dshEnvironment.ts";
export { DeepSeekPatches } from "./configuration/dshPatches.ts";
export { dshSkillRoots } from "./skills/dshSkillRoots.ts";
