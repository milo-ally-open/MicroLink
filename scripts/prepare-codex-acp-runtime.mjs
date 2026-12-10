import { createHash } from "node:crypto";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const buildRoot = path.join(projectRoot, "build");
const runtimeDirectory = path.join(buildRoot, "codex-acp-runtime");
const manifestDirectory = path.join(projectRoot, "scripts", "acp", "codex-acp-runtime");
const lockPath = path.join(manifestDirectory, "package-lock.json");
const packagePath = path.join(runtimeDirectory, "node_modules", "@agentclientprotocol", "codex-acp");
const packageEntryPath = path.join(packagePath, "dist", "index.js");
const packageLockStampPath = path.join(runtimeDirectory, ".vibestudio-package-lock.sha256");
const expectedBridgeSha256 = "a1c465ed2667750c1edf30dd459889bb975f7e011a48ea5f64463687ffe4a23b";
const requiredRuntimePackages = [
  "@agentclientprotocol/sdk",
  "@openai/codex",
  "cross-spawn",
  "diff",
  "open",
  "vscode-jsonrpc",
  "zod"
];

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function runNpm(args) {
  console.info(`\n> npm ${args.join(" ")}`);
  const npmExecPath = process.env.npm_execpath;
  const result = npmExecPath
    ? spawnSync(process.execPath, [npmExecPath, ...args], { cwd: runtimeDirectory, stdio: "inherit", windowsHide: false })
    : process.platform === "win32"
      ? spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `npm.cmd ${args.join(" ")}`], {
          cwd: runtimeDirectory,
          stdio: "inherit",
          windowsHide: false
        })
      : spawnSync("npm", args, { cwd: runtimeDirectory, stdio: "inherit", windowsHide: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ci exited with code ${result.status ?? "unknown"}.`);
}

async function isCompleteRuntime(lockHash) {
  try {
    const [stamp, manifestText, entry] = await Promise.all([
      readFile(packageLockStampPath, "utf8"),
      readFile(path.join(packagePath, "package.json"), "utf8"),
      readFile(packageEntryPath)
    ]);
    const manifest = JSON.parse(manifestText);
    if (stamp.trim() !== lockHash || manifest.version !== "2.13.0" || manifest.type !== "module") return false;
    if (sha256(entry) !== expectedBridgeSha256) return false;
    await Promise.all(requiredRuntimePackages.map((name) => access(path.join(runtimeDirectory, "node_modules", ...name.split("/"), "package.json"))));
    return true;
  } catch {
    return false;
  }
}

async function safeRemoveRuntimeStage() {
  const normalizedBuildRoot = path.resolve(buildRoot);
  const normalizedTarget = path.resolve(runtimeDirectory);
  if (path.dirname(normalizedTarget) !== normalizedBuildRoot || path.basename(normalizedTarget) !== "codex-acp-runtime") {
    throw new Error(`Refusing to clean an unexpected Codex ACP staging path: ${normalizedTarget}`);
  }
  await rm(normalizedTarget, { recursive: true, force: true });
}

async function prepare() {
  const lockHash = sha256(await readFile(lockPath));
  if (await isCompleteRuntime(lockHash)) {
    console.info("Pinned Codex ACP runtime is already prepared.");
    return;
  }

  await safeRemoveRuntimeStage();
  await mkdir(runtimeDirectory, { recursive: true });
  await Promise.all(["package.json", "package-lock.json"].map((name) =>
    readFile(path.join(manifestDirectory, name)).then((contents) => writeFile(path.join(runtimeDirectory, name), contents))
  ));

  runNpm(["ci", "--omit=dev", "--omit=optional", "--ignore-scripts", "--no-audit", "--no-fund"]);
  await writeFile(packageLockStampPath, `${lockHash}\n`, "ascii");
  if (!(await isCompleteRuntime(lockHash))) {
    throw new Error("The pinned Codex ACP runtime failed package, dependency, or SHA-256 verification.");
  }
  console.info("Pinned Codex ACP runtime is ready for packaging.");
}

async function clean() {
  await safeRemoveRuntimeStage();
  console.info("Removed the temporary Codex ACP packaging stage.");
}

(process.argv.includes("--clean") ? clean() : prepare()).catch((error) => {
  console.error("Codex ACP runtime preparation failed:", error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
});
