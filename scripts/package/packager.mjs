import { spawn, spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CODEX_ACP_VERSION, validateFreshArtifacts, validatePackagedResources, sha256File } from "./validation.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const packageJsonPath = path.join(projectRoot, "package.json");
const packageLockPath = path.join(projectRoot, "package-lock.json");
const codexRuntimeScript = path.join(projectRoot, "scripts", "prepare-codex-acp-runtime.mjs");
const terminalRuntimeScript = path.join(projectRoot, "scripts", "prepare-terminal-runtime.mjs");
const electronBuilderCli = path.join(projectRoot, "node_modules", "electron-builder", "cli.js");
const packageManagerCli = process.env.npm_execpath;
const activeChildren = new Set();
let logStream;
let currentLogPath;
let interruptedBySignal = false;

const configurations = {
  win: {
    os: "win32",
    arch: "x64",
    output: "win",
    args: ["--win", "nsis", "--x64"],
    artifact: /^Vibe-Studio-.*-setup-x64\.exe$/i,
    minimumArtifactBytes: 100 * 1024 * 1024
  },
  mac: {
    os: "darwin",
    arch: process.arch,
    output: "mac",
    args: ["--mac", "dmg", `--${process.arch}`],
    artifact: /^Vibe-Studio-.*-(x64|arm64)\.dmg$/i,
    minimumArtifactBytes: 50 * 1024 * 1024
  },
  linux: {
    os: "linux",
    arch: process.arch,
    output: "linux",
    args: ["--linux", "AppImage", "deb", `--${process.arch}`],
    artifact: /^Vibe-Studio-.*\.(AppImage|deb)$/i,
    minimumArtifactBytes: 50 * 1024 * 1024
  }
};

function safeError(error) {
  return error instanceof Error ? error.stack || error.message : String(error);
}

function log(text) {
  process.stdout.write(text);
  logStream?.write(text);
}

function signalChildProcessTree(child, signal = "SIGTERM") {
  if (process.platform === "win32") {
    if (child.pid) {
      const killer = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${child.pid} /T /F`], { windowsHide: true, stdio: "ignore" });
      killer.unref();
    }
    return;
  }
  if (!child.pid) return;
  try { process.kill(-child.pid, signal); }
  catch { child.kill(signal); }
}

function addSignalHandlers() {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (interruptedBySignal) return;
      interruptedBySignal = true;
      log(`\nReceived ${signal}; stopping packaging child processes and cleaning temporary runtime files...\n`);
      for (const child of activeChildren) {
        signalChildProcessTree(child, signal);
      }
    });
  }
}

function assertSupportedNode() {
  const [major, minor, patch] = process.versions.node.split(".").map(Number);
  const meetsFloor = major > 24 || (major === 24 && (minor > 22 || (minor === 22 && patch >= 3)));
  if (!meetsFloor) throw new Error(`Use Node.js 24.22.3 or later to package VibeStudio. Current: ${process.versions.node}.`);
}

function runCommand(executable, args, label, options = {}) {
  const { cwd = projectRoot, env = process.env, timeoutMs = 30 * 60_000, stdio = "pipe", allowAfterInterrupt = false, consoleOutput = "all" } = options;
  log(`\n> ${label}\n  ${executable} ${args.join(" ")}\n`);
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const child = spawn(executable, args, { cwd, env, windowsHide: true, detached: process.platform !== "win32", stdio });
    activeChildren.add(child);
    let timedOut = false;
    let lastOutputAt = startedAt;
    const timer = timeoutMs > 0 ? setTimeout(() => {
      timedOut = true;
      const timeoutLabel = timeoutMs < 60_000 ? `${Math.ceil(timeoutMs / 1000)} seconds` : `${Math.ceil(timeoutMs / 60_000)} minutes`;
      log(`\nTimed out after ${timeoutLabel}: ${label}\n`);
      signalChildProcessTree(child, "SIGTERM");
      setTimeout(() => signalChildProcessTree(child, "SIGKILL"), 5000).unref();
    }, timeoutMs) : undefined;
    timer?.unref();
    const heartbeat = setInterval(() => {
      if (Date.now() - lastOutputAt < 30_000) return;
      const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
      log(`Still running: ${label} (${elapsedSeconds}s elapsed). Detailed output is in ${currentLogPath || "the packaging log"}.\n`);
      lastOutputAt = Date.now();
    }, 30_000);
    heartbeat.unref();
    let capturedOutput = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream?.on("data", (chunk) => {
        lastOutputAt = Date.now();
        const text = chunk.toString();
        capturedOutput = `${capturedOutput}${text}`.slice(-32_000);
        logStream?.write(text);
        if (consoleOutput === "all") process.stdout.write(text);
        else {
          const importantLines = text.split(/(?<=\n)/).filter((line) => /error|warning|failed|packaging\s+platform|target=|appOutDir|created|downloaded|fusing|finished|skipped dependencies|installer/i.test(line));
          for (const line of importantLines) process.stdout.write(line);
        }
      });
    }
    child.once("error", (error) => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      activeChildren.delete(child);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      activeChildren.delete(child);
      if (timedOut) reject(new Error(`${label} exceeded its timeout.`));
      else if (interruptedBySignal && !allowAfterInterrupt) reject(new Error(`Packaging interrupted while running ${label}.`));
      else if (code !== 0) reject(new Error(`${label} exited with code ${code ?? signal ?? "unknown"}.`));
      else resolve({ code, signal, output: capturedOutput });
    });
  });
}

async function runNodeScript(scriptPath, args, label) {
  await runCommand(process.execPath, [scriptPath, ...args], label);
}

async function runNpm(args, label) {
  if (!packageManagerCli) throw new Error("This command must be run with npm run so the locked npm CLI is available. Run npm ci, then npm run package:<platform>.");
  await runCommand(process.execPath, [packageManagerCli, ...args], label);
}

async function fileExists(filePath) {
  try { await access(filePath); return true; }
  catch { return false; }
}

async function applyNsisUninstallerWorkaround() {
  const expectedBuilderVersion = "26.18.0";
  const builderManifestPath = path.join(projectRoot, "node_modules", "app-builder-lib", "package.json");
  const targetPath = path.join(projectRoot, "node_modules", "app-builder-lib", "out", "targets", "nsis", "NsisTarget.js");
  const builder = JSON.parse(await readFile(builderManifestPath, "utf8"));
  if (builder.version !== expectedBuilderVersion) {
    throw new Error(`Expected app-builder-lib ${expectedBuilderVersion}, got ${builder.version}. Review the NSIS workaround before upgrading electron-builder.`);
  }
  const source = await readFile(targetPath, "utf8");
  const lineEnding = source.includes("\r\n") ? "\r\n" : "\n";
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
  const pristine = normalized.includes(replacement) ? normalized.replace(replacement, original) : normalized;
  if (!pristine.includes(original)) throw new Error("Could not find the expected electron-builder 26.18.0 NSIS code block; refusing to patch an unknown version.");
  await writeFile(targetPath, pristine.replace(original, replacement).replaceAll("\n", lineEnding), "utf8");
  log("Applied the guarded electron-builder 26.18.0 NSIS workaround.\n");
  return { targetPath, contents: pristine.replaceAll("\n", lineEnding) };
}

async function removeFreshBuildStaging(platform, releaseDirectory, packageManifest, architecture, startedAt) {
  const expectedPaths = platform === "win"
    ? ["win-unpacked"]
    : platform === "mac"
      ? [`mac-${architecture}`]
      : ["linux-unpacked"];
  for (const name of expectedPaths) {
    const target = path.join(releaseDirectory, name);
    if (path.dirname(path.resolve(target)) !== path.resolve(releaseDirectory) || path.basename(target) !== name) {
      throw new Error(`Refusing to remove an unexpected package staging path: ${target}`);
    }
    try {
      const marker = platform === "mac"
        ? path.join(target, "VibeStudio.app", "Contents", "Resources", "app.asar")
        : path.join(target, "resources", "app.asar");
      const markerInfo = await stat(marker);
      if (markerInfo.mtimeMs >= startedAt - 2000) {
        await rm(target, { recursive: true, force: true });
        log(`Removed temporary ${platform} application staging tree.\n`);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  if (platform === "win") {
    const archiveName = `${packageManifest.name}-${packageManifest.version}-${architecture}.nsis.7z`;
    const archivePath = path.join(releaseDirectory, archiveName);
    if (path.dirname(path.resolve(archivePath)) !== path.resolve(releaseDirectory) || path.basename(archivePath) !== archiveName) {
      throw new Error(`Refusing to remove an unexpected NSIS intermediate: ${archivePath}`);
    }
    try {
      const archiveInfo = await stat(archivePath);
      if (archiveInfo.mtimeMs >= startedAt - 2000) await rm(archivePath, { force: true });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
}

function windowsTaskKill(child) {
  if (process.platform !== "win32" || !child.pid) return Promise.resolve();
  return runCommand(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `taskkill /pid ${child.pid} /T /F`], "Stop smoke-test process tree", { timeoutMs: 15_000 }).catch(() => {});
}

function waitForChildClose(child, timeoutMs = 15_000) {
  if (child.stdout?.destroyed && child.stderr?.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function removeTemporaryTree(target, expectedPrefix) {
  const temporaryBase = path.resolve(os.tmpdir());
  const normalizedTarget = path.resolve(target);
  if (path.dirname(normalizedTarget) !== temporaryBase || !path.basename(normalizedTarget).startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove an unexpected package smoke-test path: ${normalizedTarget}`);
  }
  // Windows releases Chromium file handles asynchronously after taskkill. Retry
  // transient EBUSY/EPERM/ENOTEMPTY errors instead of failing a valid package.
  await rm(normalizedTarget, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
}

async function findResourceDirectory(root, depth = 0) {
  if (depth > 8) return null;
  const appAsar = path.join(root, "resources", "app.asar");
  if (await fileExists(appAsar)) return path.join(root, "resources");
  const macResources = path.join(root, "Contents", "Resources", "app.asar");
  if (await fileExists(macResources)) return path.dirname(macResources);
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); }
  catch { return null; }
  for (const entry of entries) {
    if (!entry.isDirectory() || ["locales", "swiftshader", "node_modules"].includes(entry.name)) continue;
    const found = await findResourceDirectory(path.join(root, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

async function findAppExecutable(root, resourcesPath, platform) {
  const candidates = platform === "darwin"
    ? [path.join(path.dirname(resourcesPath), "MacOS", "VibeStudio")]
    : platform === "win32"
      ? [path.join(path.dirname(resourcesPath), "VibeStudio.exe")]
      : [path.join(path.dirname(resourcesPath), "vibestudio"), path.join(path.dirname(resourcesPath), "VibeStudio")];
  for (const candidate of candidates) if (await fileExists(candidate)) return candidate;
  // AppImage and Debian layouts may place the executable next to the bundle's
  // outer directory; search only a few levels to avoid traversing resources.
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length) {
    const { directory, depth } = queue.shift();
    if (depth > 6) continue;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch { continue; }
    for (const entry of entries) {
      const target = path.join(directory, entry.name);
      if (entry.isFile() && (entry.name === "VibeStudio.exe" || entry.name === "VibeStudio" || entry.name === "vibestudio")) {
        const siblingResources = path.join(directory, "resources", "app.asar");
        if (await fileExists(siblingResources)) return target;
      } else if (entry.isDirectory() && entry.name !== "resources" && entry.name !== "node_modules") {
        queue.push({ directory: target, depth: depth + 1 });
      }
    }
  }
  throw new Error(`Could not find the VibeStudio executable beside packaged resources at ${resourcesPath}.`);
}

async function assertPackagedElectronRuntime(executable, resourcesPath) {
  const bridgeEntry = path.join(resourcesPath, "codex-acp-runtime", "node_modules", "@agentclientprotocol", "codex-acp", "dist", "index.js");
  const nodeEnv = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  const versionResult = await runCommand(executable, ["--version"], "Check packaged Electron Node runtime", { env: nodeEnv, timeoutMs: 30_000 });
  const runtimeVersion = versionResult.output.match(/v(\d+\.\d+\.\d+)/)?.[1];
  if (!runtimeVersion) throw new Error("Could not determine the Node.js version embedded in packaged Electron.");
  const [major, minor, patch] = runtimeVersion.split(".").map(Number);
  if (!(major > 24 || (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))))) {
    throw new Error(`The packaged Electron Node.js runtime is unsupported: ${runtimeVersion}. Expected 24.22.3 or later.`);
  }
  const bridgeResult = await runCommand(executable, [bridgeEntry, "--version"], "Load packaged Codex ACP bridge and its complete dependency graph", { env: nodeEnv, timeoutMs: 30_000 });
  if (!bridgeResult.output.includes(`@agentclientprotocol/codex-acp ${CODEX_ACP_VERSION}`)) {
    throw new Error(`Packaged Codex ACP bridge did not report its expected version ${CODEX_ACP_VERSION}.`);
  }
}

async function runApplicationBootSmokeOnce(executable, workingRoot, platform, attempt) {
  const isolatedData = await mkdtemp(path.join(os.tmpdir(), "vibestudio-package-smoke-data-"));
  const smokeEnv = { ...process.env, VIBESTUDIO_PACKAGE_SMOKE_TEST: "1", VIBESTUDIO_PACKAGE_SMOKE_DATA: isolatedData };
  const command = platform === "linux" && !process.env.DISPLAY
    ? "xvfb-run"
    : executable;
  const loggingArgs = ["--enable-logging=stderr"];
  const args = command === "xvfb-run" ? ["-a", executable, ...loggingArgs] : loggingArgs;
  log(`\n> Launch packaged VibeStudio and wait for renderer readiness (attempt ${attempt})\n`);
  const child = spawn(command, args, { cwd: workingRoot, env: smokeEnv, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
  activeChildren.add(child);
  let output = "";
  let settled = false;
  const readiness = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Packaged application did not reach renderer readiness within 90 seconds. Recent output:\n${output.slice(-8000)}`));
    }, 90_000);
    const collect = (chunk) => {
      const text = chunk.toString();
      output = `${output}${text}`.slice(-16_000);
      log(text);
      if (!settled && output.includes("Vibe Studio renderer ready.")) {
        settled = true;
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code, signal) => {
      activeChildren.delete(child);
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(new Error(`Packaged application exited before renderer readiness (code ${code ?? "none"}, signal ${signal ?? "none"}). Recent output:\n${output.slice(-8000)}`));
    });
  });

  try {
    await readiness;
    log("Packaged application initialized its main process, Agent services, and renderer.\n");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (process.platform === "win32") {
        await windowsTaskKill(child);
        await waitForChildClose(child);
      }
      else {
        signalChildProcessTree(child, "SIGTERM");
        await new Promise((resolve) => {
          const timer = setTimeout(() => { signalChildProcessTree(child, "SIGKILL"); resolve(); }, 10_000);
          child.once("close", () => { clearTimeout(timer); resolve(); });
        });
      }
    }
    activeChildren.delete(child);
    await removeTemporaryTree(isolatedData, "vibestudio-package-smoke-data-");
  }
}

async function runApplicationBootSmoke(executable, workingRoot, platform) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await runApplicationBootSmokeOnce(executable, workingRoot, platform, attempt);
      return;
    } catch (error) {
      const windowsEarlyNativeExit = platform === "win32" && error instanceof Error &&
        error.message.includes("code 2147483651") && /Recent output:\s*$/.test(error.message);
      if (!windowsEarlyNativeExit || attempt === 2) throw error;
      log("Windows exited with STATUS_BREAKPOINT before emitting startup logs; retrying the isolated launch smoke once.\n");
    }
  }
}

async function validateInstalledBundle(root, platform, smokeDataRoot = root) {
  const resourcesPath = await findResourceDirectory(root);
  if (!resourcesPath) throw new Error(`Could not find resources/app.asar in the installed package at ${root}.`);
  await validatePackagedResources(resourcesPath);
  const executable = await findAppExecutable(root, resourcesPath, platform);
  await assertPackagedElectronRuntime(executable, resourcesPath);
  await runApplicationBootSmoke(executable, smokeDataRoot, platform);
}

async function runWindowsInstallerSmoke(installerPath) {
  const releaseDirectory = path.dirname(installerPath);
  const uninstallRoots = [
    "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall"
  ];
  const hasExistingRegistration = uninstallRoots.some((root) => {
    const result = spawnSync("reg.exe", ["query", root, "/s"], { encoding: "utf8", windowsHide: true });
    return result.status === 0 && /DisplayName\s+REG_SZ\s+(?:Vibe Studio|MicroLink)(?:\s|$)/im.test(result.stdout || "");
  });
  if (hasExistingRegistration && process.env.CI !== "true") {
    log("A VibeStudio install is already registered on this computer. To preserve its uninstall entry and shortcuts, extracting the generated NSIS payload into an isolated temporary directory; clean CI installs and uninstalls the exact installer.\n");
    await runWindowsInstallerArchiveSmoke(installerPath);
    return;
  }
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "vibestudio-package-e2e-"));
  const installDirectory = path.join(temporaryRoot, "installed-app");
  try {
    await runCommand(installerPath, ["/S", `/D=${installDirectory}`], "Silently install generated Windows installer into isolated temporary directory", { timeoutMs: 15 * 60_000 });
    await validateInstalledBundle(installDirectory, "win32");
    const uninstaller = path.join(installDirectory, "Uninstall VibeStudio.exe");
    if (await fileExists(uninstaller)) await runCommand(uninstaller, ["/S"], "Uninstall Windows packaging smoke-test copy", { timeoutMs: 3 * 60_000 });
  } finally {
    await removeTemporaryTree(temporaryRoot, "vibestudio-package-e2e-");
  }
}

async function runWindowsInstallerArchiveSmoke(installerPath) {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "vibestudio-package-e2e-"));
  try {
    const sevenZipModulePath = path.join(projectRoot, "node_modules", "app-builder-lib", "out", "toolsets", "7zip.js");
    const sevenZipModule = await import(pathToFileURL(sevenZipModulePath).href);
    const getPath7za = sevenZipModule.getPath7za ?? sevenZipModule.default?.getPath7za;
    if (typeof getPath7za !== "function") throw new Error("electron-builder did not expose its locked 7-Zip extractor.");
    const sevenZipPath = await getPath7za();
    await runCommand(sevenZipPath, ["x", "-bd", installerPath, `-o${temporaryRoot}`, "-y"], "Extract generated NSIS payload without changing installation state", { timeoutMs: 5 * 60_000 });
    await validateInstalledBundle(temporaryRoot, "win32", temporaryRoot);
  } finally {
    await removeTemporaryTree(temporaryRoot, "vibestudio-package-e2e-");
  }
}

async function runMacDmgSmoke(dmgPath) {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "vibestudio-package-e2e-"));
  const mountPath = path.join(temporaryRoot, "mounted-dmg");
  await mkdir(mountPath);
  let attached = false;
  try {
    await runCommand("hdiutil", ["attach", "-readonly", "-nobrowse", "-mountpoint", mountPath, dmgPath], "Mount generated macOS DMG", { timeoutMs: 60_000 });
    attached = true;
    const entries = await readdir(mountPath, { withFileTypes: true });
    const appBundle = entries.find((entry) => entry.isDirectory() && entry.name.endsWith(".app"));
    if (!appBundle) throw new Error("Generated macOS DMG does not contain a VibeStudio .app bundle.");
    await validateInstalledBundle(path.join(mountPath, appBundle.name), "darwin", temporaryRoot);
  } finally {
    if (attached) await runCommand("hdiutil", ["detach", mountPath, "-force"], "Detach macOS DMG smoke-test volume", { timeoutMs: 60_000 }).catch((error) => log(`${safeError(error)}\n`));
    await removeTemporaryTree(temporaryRoot, "vibestudio-package-e2e-");
  }
}

async function runLinuxArtifactSmoke(artifactPath, kind) {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "vibestudio-package-e2e-"));
  try {
    let packageRoot;
    if (kind === "deb") {
      packageRoot = path.join(temporaryRoot, "deb-root");
      await mkdir(packageRoot);
      await runCommand("dpkg-deb", ["-x", artifactPath, packageRoot], "Extract generated Debian package", { timeoutMs: 60_000 });
    } else {
      await runCommand(artifactPath, ["--appimage-extract"], "Extract generated AppImage without FUSE", { cwd: temporaryRoot, timeoutMs: 5 * 60_000 });
      packageRoot = path.join(temporaryRoot, "squashfs-root");
    }
    await validateInstalledBundle(packageRoot, "linux", temporaryRoot);
  } finally {
    await removeTemporaryTree(temporaryRoot, "vibestudio-package-e2e-");
  }
}

async function testArtifact(artifact, platform) {
  if (platform === "win") return runWindowsInstallerSmoke(artifact.path);
  if (platform === "mac") return runMacDmgSmoke(artifact.path);
  return runLinuxArtifactSmoke(artifact.path, artifact.name.toLowerCase().endsWith(".deb") ? "deb" : "appimage");
}

async function writeArtifactMetadata(artifact, packageManifest, packageLockHash, builderVersion, platform) {
  const hash = await sha256File(artifact.path);
  await writeFile(`${artifact.path}.sha256`, `${hash}  ${artifact.name}\n`, "ascii");
  const platformName = platform === "win" ? "Windows NSIS" : platform === "mac" ? "macOS DMG" : "Linux AppImage/DEB";
  const info = [
    "Product: Vibe Studio",
    `Version: ${packageManifest.version}`,
    `Target: ${platformName} ${process.arch}`,
    "Node.js runtime: Electron-bundled Node mode (RunAsNode fuse enabled)",
    `Packaging host: ${process.platform} ${process.arch}`,
    `Node.js build runtime: ${process.versions.node}`,
    `Electron: ${packageManifest.devDependencies.electron}`,
    `electron-builder: ${builderVersion}`,
    `Archive compression: ${platform === "win" ? "NSIS LZMA level 5" : "electron-builder normal"}`,
    `package-lock.json SHA-256: ${packageLockHash}`,
    `Artifact SHA-256: ${hash}`
  ].join("\n") + "\n";
  await writeFile(`${artifact.path}.build-info.txt`, info, "utf8");
  log(`\nArtifact: ${artifact.path}\nSize: ${artifact.size} bytes\nSHA-256: ${hash}\n`);
}

async function ensureBuildDependencies() {
  for (const requiredPath of [electronBuilderCli, path.join(projectRoot, "node_modules", "electron-vite", "bin", "electron-vite.js"), path.join(projectRoot, "node_modules", "typescript", "bin", "tsc")]) {
    if (!(await fileExists(requiredPath))) throw new Error(`Required build dependency is missing: ${requiredPath}. Run npm ci and retry.`);
  }
  await access(packageLockPath);
}

export async function packagePlatform(platform) {
  const config = configurations[platform];
  if (!config) throw new Error(`Unknown packaging target '${platform}'. Expected win, mac, or linux.`);
  if (process.platform !== config.os) throw new Error(`Build ${platform} packages on a native ${config.os} host; current host is ${process.platform}.`);
  if (platform === "win" && process.arch !== "x64") throw new Error("Windows packaging currently supports x64 only.");
  assertSupportedNode();
  await ensureBuildDependencies();

  const releaseDirectory = path.join(projectRoot, "release", config.output);
  const logsDirectory = path.join(projectRoot, "release", "logs");
  await mkdir(releaseDirectory, { recursive: true });
  await mkdir(logsDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const logPath = path.join(logsDirectory, `package-${platform}-${config.arch}-${timestamp}.log`);
  currentLogPath = logPath;
  logStream = createWriteStream(logPath, { flags: "wx" });
  log(`VibeStudio ${platform} package pipeline\nNode ${process.versions.node} · ${process.platform} ${process.arch}\nDetailed log: ${logPath}\n`);
  addSignalHandlers();

  const codexStageExists = await fileExists(path.join(projectRoot, "build", "codex-acp-runtime"));
  const buildStartedAt = Date.now();
  let packageManifest;
  let nsisWorkaroundBackup;
  try {
    packageManifest = JSON.parse(await readFile(packageJsonPath, "utf8"));
    const packageLockHash = await sha256File(packageLockPath);
    const runtimeBuildInfo = await readFile(path.join(projectRoot, "node_modules", "electron-builder", "package.json"), "utf8");
    const builderVersion = JSON.parse(runtimeBuildInfo).version;
    if (builderVersion !== packageManifest.devDependencies["electron-builder"]) {
      throw new Error(`electron-builder ${builderVersion} is installed, but package.json locks ${packageManifest.devDependencies["electron-builder"]}. Run npm ci.`);
    }
    const isCurrentArtifact = (name) => config.artifact.test(name) && name.startsWith(`Vibe-Studio-${packageManifest.version}-`);

    if (platform !== "win") {
      const iconPath = path.join(projectRoot, "build", "icon.png");
      await mkdir(path.dirname(iconPath), { recursive: true });
      await copyFile(path.join(projectRoot, "src", "renderer", "src", "assets", "app-icon-rounded.png"), iconPath);
    }

    await runNodeScript(terminalRuntimeScript, [], "Verify the platform PTY runtime for the integrated terminal");
    await runNpm(["run", "test:architecture"], "Run typecheck, production build, and architecture regression suite");
    await runNodeScript(codexRuntimeScript, [], "Prepare and verify pinned Codex ACP runtime");
    if (platform === "win") nsisWorkaroundBackup = await applyNsisUninstallerWorkaround();

    const previousArtifacts = (await readdir(releaseDirectory)).filter((name) => config.artifact.test(name));
    for (const name of previousArtifacts) {
      await Promise.all([
        rm(path.join(releaseDirectory, `${name}.sha256`), { force: true }),
        rm(path.join(releaseDirectory, `${name}.build-info.txt`), { force: true })
      ]);
    }

    const builderEnv = {
      ...process.env,
      DEBUG: [process.env.DEBUG, "electron-builder"].filter(Boolean).join(","),
      ...(platform === "win" ? { ELECTRON_BUILDER_COMPRESSION_LEVEL: "5" } : {})
    };
    await runCommand(process.execPath, [electronBuilderCli, "--config", "electron-builder.config.mjs", ...config.args], `Build ${platform} ${config.arch} distributable`, { env: builderEnv, timeoutMs: 45 * 60_000, consoleOutput: "summary" });

    if (platform === "win") {
      const icaclsPath = path.join(process.env.WINDIR || process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe");
      const windowsInstallers = (await readdir(releaseDirectory)).filter(isCurrentArtifact);
      if (windowsInstallers.length === 1) {
        await runCommand(icaclsPath, [path.join(releaseDirectory, windowsInstallers[0]), "/setintegritylevel", "Medium", "/C"], "Set Windows installer integrity level");
      }
    }

    const candidates = (await readdir(releaseDirectory)).filter(isCurrentArtifact);
    const artifacts = await validateFreshArtifacts(releaseDirectory, candidates, buildStartedAt, config.minimumArtifactBytes);
    if (platform === "win" && artifacts.length !== 1) throw new Error(`Expected one Windows NSIS installer, found ${artifacts.length}.`);
    if (platform === "mac" && artifacts.length !== 1) throw new Error(`Expected one macOS DMG for ${config.arch}, found ${artifacts.length}.`);
    if (platform === "linux" && (artifacts.length !== 2 || !artifacts.some((item) => item.name.endsWith(".deb")) || !artifacts.some((item) => item.name.endsWith(".AppImage")))) {
      throw new Error(`Expected fresh AppImage and DEB outputs, found: ${artifacts.map((item) => item.name).join(", ") || "none"}.`);
    }

    for (const artifact of artifacts) await testArtifact(artifact, platform);
    for (const artifact of artifacts) await writeArtifactMetadata(artifact, packageManifest, packageLockHash, builderVersion, platform);
    log(`\nPackaging and end-to-end validation passed.\n`);
    return artifacts;
  } catch (error) {
    // Preserve the actionable failure in the per-run log before cleanup closes
    // the stream; wrapper-level console errors alone are easy to lose in CI.
    log(`\nPackaging failed: ${safeError(error)}\n`);
    throw error;
  } finally {
    if (packageManifest) {
      await removeFreshBuildStaging(platform, releaseDirectory, packageManifest, config.arch, buildStartedAt)
        .catch((error) => log(`Staging cleanup warning: ${safeError(error)}\n`));
    }
    if (!codexStageExists || await fileExists(path.join(projectRoot, "build", "codex-acp-runtime"))) {
      await runCommand(process.execPath, [codexRuntimeScript, "--clean"], "Remove temporary Codex ACP staging files", { allowAfterInterrupt: true, timeoutMs: 60_000 })
        .catch((error) => log(`Cleanup warning: ${safeError(error)}\n`));
    }
    if (nsisWorkaroundBackup) {
      await writeFile(nsisWorkaroundBackup.targetPath, nsisWorkaroundBackup.contents)
        .then(() => log("Restored the installed electron-builder NSIS source after packaging.\n"))
        .catch((error) => log(`NSIS source restore warning: ${safeError(error)}\n`));
    }
    if (logStream) {
      await new Promise((resolve) => logStream.end(resolve));
      logStream = undefined;
    }
    if (interruptedBySignal && process.exitCode === undefined) process.exitCode = 130;
  }
}
