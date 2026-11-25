import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const nodeVersion = "24.22.3";
const nodeArchiveName = `node-v${nodeVersion}-win-x64.zip`;
const nodeArchiveUrl = `https://nodejs.org/dist/v${nodeVersion}/${nodeArchiveName}`;
const expectedNodeSha256 = "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f";
const buildRoot = path.join(projectRoot, "build");
const downloadsDirectory = path.join(buildRoot, "downloads");
const nodeArchivePath = path.join(downloadsDirectory, nodeArchiveName);
const extractedNodeRoot = path.join(buildRoot, `node-v${nodeVersion}-win-x64`);
const expectedNodeRoot = path.join(extractedNodeRoot, `node-v${nodeVersion}-win-x64`);
const runtimePath = path.join(expectedNodeRoot, "node.exe");
const appRuntime = path.join(buildRoot, "app-runtime");
const releaseDirectory = path.join(projectRoot, "release", "win");
const powershellPath = path.join(process.env.WINDIR || process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const icaclsPath = path.join(process.env.WINDIR || process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe");

function diagnosticError(error) {
  const value = error instanceof Error ? error.stack || error.message : String(error);
  return /[^\x09\x0a\x0d\x20-\x7e]/.test(value)
    ? "Error details were omitted because the source message is not in English."
    : value;
}

function powershellLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function run(executable, args, label) {
  console.info(`\n> ${label}`);
  const result = spawnSync(executable, args, { cwd: projectRoot, stdio: "inherit", windowsHide: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} exited with code ${result.status ?? "unknown"}.`);
}

function runNodeScript(script, args, label) {
  run(process.execPath, [script, ...args], label);
}

function runPowerShell(command, label) {
  const encoded = Buffer.from(command, "utf16le").toString("base64");
  run(powershellPath, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], label);
}

async function sha256(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function ensureNodeArchive() {
  await mkdir(downloadsDirectory, { recursive: true });
  if (await existsWithExpectedHash(nodeArchivePath, expectedNodeSha256)) return;
  await rm(nodeArchivePath, { force: true });

  console.info(`Downloading Node.js ${nodeVersion} from nodejs.org...`);
  const temporaryPath = `${nodeArchivePath}.download`;
  try {
    const command = `$ErrorActionPreference = 'Stop'; [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri ${powershellLiteral(nodeArchiveUrl)} -OutFile ${powershellLiteral(temporaryPath)}`;
    runPowerShell(command, "Download pinned Node.js distribution");
    const actualHash = await sha256(temporaryPath);
    if (actualHash !== expectedNodeSha256) {
      throw new Error(`Node.js archive checksum mismatch. Expected ${expectedNodeSha256}, got ${actualHash}.`);
    }
    await rename(temporaryPath, nodeArchivePath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

async function existsWithExpectedHash(filePath, expectedHash) {
  try { return (await sha256(filePath)) === expectedHash; }
  catch { return false; }
}

async function ensureBundledNode() {
  await ensureNodeArchive();
  if (!(await pathExists(runtimePath))) {
    const command = `$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath ${powershellLiteral(nodeArchivePath)} -DestinationPath ${powershellLiteral(extractedNodeRoot)} -Force`;
    runPowerShell(command, "Extract verified Node.js archive");
  }
  if (!(await pathExists(runtimePath))) throw new Error("The verified Node.js archive did not contain the expected node.exe.");

  const versionResult = spawnSync(runtimePath, ["--version"], { cwd: projectRoot, encoding: "utf8", windowsHide: true });
  if (versionResult.error) throw versionResult.error;
  const actualVersion = (versionResult.stdout || "").trim();
  if (versionResult.status !== 0 || actualVersion !== `v${nodeVersion}`) {
    throw new Error(`Unexpected packaged Node runtime version: ${actualVersion}. Expected v${nodeVersion}.`);
  }

  const appRuntimeBin = path.join(appRuntime, "bin");
  await mkdir(appRuntimeBin, { recursive: true });
  await copyFile(runtimePath, path.join(appRuntimeBin, "node.exe"));
  const licensePath = path.join(expectedNodeRoot, "LICENSE");
  if (!(await pathExists(licensePath))) throw new Error("Node.js license file is missing from the verified distribution.");
  await copyFile(licensePath, path.join(appRuntime, "NODE-LICENSE.txt"));
  return { archiveSha256: expectedNodeSha256, runtimeVersion: actualVersion };
}

async function pathExists(filePath) {
  try { await stat(filePath); return true; }
  catch { return false; }
}

async function applyNsisUninstallerWorkaround() {
  const expectedBuilderVersion = "26.18.0";
  const builderPackagePath = path.join(projectRoot, "node_modules", "app-builder-lib", "package.json");
  const targetPath = path.join(projectRoot, "node_modules", "app-builder-lib", "out", "targets", "nsis", "NsisTarget.js");
  const builderPackage = JSON.parse(await readFile(builderPackagePath, "utf8"));
  if (builderPackage.version !== expectedBuilderVersion) {
    throw new Error(`Expected app-builder-lib ${expectedBuilderVersion}, got ${builderPackage.version}. Review this workaround before upgrading electron-builder.`);
  }

  const source = await readFile(targetPath, "utf8");
  const normalized = source.replaceAll("\r\n", "\n");
  const original = [
    "        else {",
    "            const wineVm = new WineVm_1.WineVmManager((_a = packager.config.toolsets) === null || _a === void 0 ? void 0 : _a.wine);",
    "            await wineVm.exec(installerPath, [], { env: { __COMPAT_LAYER: \"RunAsInvoker\" } });",
    "        }"
  ].join("\n");
  const replacement = [
    "        else {",
    "            // Use electron-builder's PE reader instead of launching the unsigned temporary setup stub.",
    "            await nsisUtil_1.UninstallerReader.exec(installerPath, uninstallerPath);",
    "        }"
  ].join("\n");

  if (normalized.includes(replacement)) {
    console.info("NSIS uninstaller extraction workaround is already applied.");
    return;
  }
  if (!normalized.includes(original)) {
    throw new Error("Could not find the expected electron-builder 26.18.0 NSIS code block; refusing to patch an unknown version.");
  }
  const lineEnding = source.includes("\r\n") ? "\r\n" : "\n";
  await writeFile(targetPath, normalized.replace(original, replacement).replaceAll("\n", lineEnding), "utf8");
  console.info("Applied the electron-builder 26.18.0 NSIS uninstaller workaround.");
}

async function getPackageVersion(packageName) {
  const packagePath = path.join(projectRoot, "node_modules", packageName, "package.json");
  return JSON.parse(await readFile(packagePath, "utf8")).version;
}

async function createInstaller(runtime) {
  const electronViteCli = path.join(projectRoot, "node_modules", "electron-vite", "bin", "electron-vite.js");
  const typeScriptCli = path.join(projectRoot, "node_modules", "typescript", "bin", "tsc");
  const electronBuilderCli = path.join(projectRoot, "node_modules", "electron-builder", "cli.js");
  for (const requiredFile of [electronViteCli, typeScriptCli, electronBuilderCli]) {
    if (!(await pathExists(requiredFile))) throw new Error(`Missing build dependency: ${requiredFile}. Run npm.cmd ci first.`);
  }

  runNodeScript(typeScriptCli, ["--noEmit"], "TypeScript typecheck");
  runNodeScript(electronViteCli, ["build"], "Build MicroLink resources");
  await applyNsisUninstallerWorkaround();

  const buildStartedAt = Date.now();
  runNodeScript(electronBuilderCli, ["--config", "electron-builder.config.mjs", "--win", "nsis", "--x64"], "Build Windows x64 installer");

  if (!(await pathExists(releaseDirectory))) throw new Error("electron-builder did not create release/win/.");
  const artifacts = await Promise.all((await readdir(releaseDirectory))
    .filter((name) => /^MicroLink-.*-setup-x64\.exe$/i.test(name))
    .map(async (name) => ({ name, modifiedAt: (await stat(path.join(releaseDirectory, name))).mtimeMs })));
  const recentArtifacts = artifacts.filter((artifact) => artifact.modifiedAt >= buildStartedAt - 2000);
  recentArtifacts.sort((left, right) => right.modifiedAt - left.modifiedAt);
  const artifact = recentArtifacts[0];
  if (!artifact) throw new Error("Packaging finished but no new Windows x64 installer was found in release/win/.");

  const artifactPath = path.join(releaseDirectory, artifact.name);
  run(icaclsPath, [artifactPath, "/setintegritylevel", "Medium", "/C"], "Set installer integrity level");
  const artifactHash = await sha256(artifactPath);
  await writeFile(`${artifactPath}.sha256`, `${artifactHash}  ${artifact.name}\n`, "ascii");

  const packageJson = JSON.parse(await readFile(path.join(projectRoot, "package.json"), "utf8"));
  const electronVersion = await getPackageVersion("electron");
  const builderVersion = await getPackageVersion("electron-builder");
  const lockHash = await sha256(path.join(projectRoot, "package-lock.json"));
  const buildInfo = [
    "Product: MicroLink",
    `Version: ${packageJson.version}`,
    "Target: Windows x64 NSIS",
    `Node.js: ${runtime.runtimeVersion}`,
    `Electron: ${electronVersion}`,
    `electron-builder: ${builderVersion}`,
    `package-lock.json SHA-256: ${lockHash}`,
    `Node.js distribution SHA-256: ${runtime.archiveSha256}`,
    `Installer SHA-256: ${artifactHash}`
  ].join("\n") + "\n";
  await writeFile(`${artifactPath}.build-info.txt`, buildInfo, "utf8");
  console.info(`\nWindows installer created: ${artifactPath}`);
  console.info(`SHA-256: ${artifactHash}`);
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw new Error("This packaging entry point builds Windows x64 installers. Use scripts/linux or scripts/mac for other platforms.");
  }
  const packageLock = path.join(projectRoot, "package-lock.json");
  if (!(await pathExists(packageLock))) throw new Error("package-lock.json is missing; install dependencies with npm.cmd ci first.");
  const runtime = await ensureBundledNode();
  await createInstaller(runtime);
}

main().catch((error) => {
  console.error("Windows packaging failed:", diagnosticError(error));
  process.exitCode = 1;
});
