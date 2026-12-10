import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const CODEX_ACP_BRIDGE_VERSION = "2.13.0";

const BRIDGE_SHA256 = "a1c465ed2667750c1edf30dd459889bb975f7e011a48ea5f64463687ffe4a23b";
const REQUIRED_RUNTIME_PACKAGES = [
  "@agentclientprotocol/sdk",
  "@openai/codex",
  "cross-spawn",
  "diff",
  "open",
  "vscode-jsonrpc",
  "zod"
] as const;

/** Resolves the complete, build-pinned ACP adapter shipped with VibeStudio. */
export class CodexAcpBridgeService {
  private readonly nodeModulesPath: string | undefined;

  constructor(nodeModulesPath: string | undefined) {
    this.nodeModulesPath = nodeModulesPath;
  }

  async getInstalledEntry(): Promise<string | null> {
    if (!this.nodeModulesPath) return null;

    const packageDirectory = path.join(this.nodeModulesPath, "@agentclientprotocol", "codex-acp");
    const entryPath = path.join(packageDirectory, "dist", "index.js");
    try {
      const [manifestText, entry] = await Promise.all([
        readFile(path.join(packageDirectory, "package.json"), "utf8"),
        readFile(entryPath)
      ]);
      const manifest = JSON.parse(manifestText) as { name?: unknown; version?: unknown; type?: unknown };
      if (manifest.name !== "@agentclientprotocol/codex-acp" || manifest.version !== CODEX_ACP_BRIDGE_VERSION || manifest.type !== "module") return null;
      if (createHash("sha256").update(entry).digest("hex") !== BRIDGE_SHA256) return null;

      await Promise.all(REQUIRED_RUNTIME_PACKAGES.map((name) => readFile(path.join(this.nodeModulesPath!, ...name.split("/"), "package.json"))));
      return entryPath;
    } catch {
      // Treat partial, altered, or dependency-incomplete runtimes as unavailable.
      return null;
    }
  }
}
