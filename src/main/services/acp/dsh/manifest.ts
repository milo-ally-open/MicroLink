import type { HarnessPluginManifest } from "../AcpContracts.ts";

export const dshHarnessManifest: HarnessPluginManifest = {
  id: "deepseek",
  name: "DeepSeek Harness",
  version: "1.0.0",
  description: "DeepSeek Harness runtime, installation discovery, authentication, profile configuration, and Skills integration.",
  capabilities: ["installation", "runtime", "authentication", "skills", "configuration"]
};
