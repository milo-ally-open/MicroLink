import type { HarnessPluginManifest } from "../AcpContracts.ts";

export const codexHarnessManifest: HarnessPluginManifest = {
  id: "codex",
  name: "Codex",
  version: "1.0.0",
  description: "Codex ACP runtime, installation discovery, authentication, configuration, and Skills integration.",
  capabilities: ["installation", "runtime", "authentication", "skills", "configuration"]
};
