import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";

export const CODEX_ACP_VERSION = "2.13.0";
export const CODEX_ACP_ENTRY_SHA256 = "a1c465ed2667750c1edf30dd459889bb975f7e011a48ea5f64463687ffe4a23b";
export const CODEX_ACP_REQUIRED_PACKAGES = [
  "@agentclientprotocol/sdk",
  "@openai/codex",
  "cross-spawn",
  "diff",
  "open",
  "vscode-jsonrpc",
  "zod"
];

export async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

export async function validatePackagedResources(resourcesPath) {
  const root = path.resolve(resourcesPath);
  const requiredFiles = [
    "app.asar",
    "app.asar.unpacked/dist/main/mcpHost.mjs",
    "dsh-acp.patch.yml",
    "dsh-agent-capability-policy.mjs",
    "codex-acp-runtime/node_modules/@agentclientprotocol/codex-acp/package.json",
    "codex-acp-runtime/node_modules/@agentclientprotocol/codex-acp/dist/index.js"
  ];
  for (const relativePath of requiredFiles) {
    const target = path.join(root, relativePath);
    try {
      const info = await stat(target);
      if (!info.isFile() || info.size === 0) throw new Error("is empty or not a file");
    } catch (error) {
      throw new Error(`Packaged resources are incomplete: ${relativePath} (${error instanceof Error ? error.message : String(error)}).`);
    }
  }

  const runtimeRoot = path.join(root, "codex-acp-runtime", "node_modules");
  const bridgePackagePath = path.join(runtimeRoot, "@agentclientprotocol", "codex-acp");
  const bridgeManifest = JSON.parse(await readFile(path.join(bridgePackagePath, "package.json"), "utf8"));
  if (bridgeManifest.name !== "@agentclientprotocol/codex-acp" || bridgeManifest.version !== CODEX_ACP_VERSION || bridgeManifest.type !== "module") {
    throw new Error(`Unexpected packaged Codex ACP bridge metadata: ${bridgeManifest.name}@${bridgeManifest.version}.`);
  }

  const entryPath = path.join(bridgePackagePath, "dist", "index.js");
  const entryHash = await sha256File(entryPath);
  if (entryHash !== CODEX_ACP_ENTRY_SHA256) {
    throw new Error(`Packaged Codex ACP bridge SHA-256 mismatch: ${entryHash}.`);
  }
  for (const packageName of CODEX_ACP_REQUIRED_PACKAGES) {
    const manifestPath = path.join(runtimeRoot, ...packageName.split("/"), "package.json");
    try { await access(manifestPath); }
    catch { throw new Error(`Packaged Codex ACP dependency is missing: ${packageName}.`); }
  }
  return { resourcesPath: root, codexAcpVersion: bridgeManifest.version, codexAcpEntrySha256: entryHash };
}

export async function validateFreshArtifacts(directory, names, startedAt, minimumBytes = 1024 * 1024) {
  if (names.length === 0) throw new Error(`No installer artifacts were produced in ${directory}.`);
  const artifacts = [];
  for (const name of names) {
    const artifactPath = path.join(directory, name);
    const info = await stat(artifactPath);
    if (!info.isFile() || info.size < minimumBytes) {
      throw new Error(`Installer artifact is unexpectedly small or invalid: ${artifactPath} (${info.size} bytes).`);
    }
    if (info.mtimeMs < startedAt - 2000) {
      throw new Error(`Refusing to report a stale installer as a successful build: ${artifactPath}.`);
    }
    artifacts.push({ path: artifactPath, name, size: info.size, modifiedAt: info.mtimeMs });
  }
  return artifacts;
}
