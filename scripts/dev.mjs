import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const electronViteCli = path.join(projectRoot, "node_modules", "electron-vite", "bin", "electron-vite.js");
const defaultDevUserData = path.join(projectRoot, ".dev-microlink-data");
const legacyDevUserData = path.join(projectRoot, ".dev-user-data");
const devUserData = process.env.MICROLINK_DEV_USER_DATA
  || defaultDevUserData;
if (path.resolve(devUserData) === path.resolve(defaultDevUserData) &&
    !existsSync(path.join(defaultDevUserData, "microlink.sqlite3")) && existsSync(legacyDevUserData)) {
  cpSync(legacyDevUserData, defaultDevUserData, { recursive: true, force: false });
}

function findCompatibleNode() {
  const directories = [];
  if (process.platform === "win32") {
    const windowsRoot = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
    const powershell = path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const userPath = spawnSync(powershell, ["-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetEnvironmentVariable('Path','User')"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true
    });
    if (userPath.status === 0) directories.push(...(userPath.stdout || "").trim().split(path.delimiter));
  }
  directories.push(...(process.env.PATH || "").split(path.delimiter));

  const binary = process.platform === "win32" ? "node.exe" : "node";
  const seen = new Set();
  for (const directory of directories.filter(Boolean)) {
    const key = process.platform === "win32" ? directory.toLowerCase() : directory;
    if (seen.has(key)) continue;
    seen.add(key);
    const candidate = path.join(directory, binary);
    const result = spawnSync(candidate, ["--version"], {
      encoding: "utf8",
      timeout: 3000,
      windowsHide: true
    });
    const match = result.stdout?.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
    if (result.status !== 0 || !match) continue;
    const [, major, minor, patch] = match.map(Number);
    const compatible = (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))) ||
      (major === 26 && (minor > 13 || (minor === 13 && patch >= 1))) || major > 26;
    if (compatible) return { path: candidate, directory, version: result.stdout.trim() };
  }
  return null;
}

const compatibleNode = findCompatibleNode();

let electronArgs = [];
if (process.env.ELECTRON_CLI_ARGS) {
  try {
    const parsed = JSON.parse(process.env.ELECTRON_CLI_ARGS);
    if (!Array.isArray(parsed) || parsed.some((argument) => typeof argument !== "string")) {
      throw new Error("ELECTRON_CLI_ARGS must be a JSON string array.");
    }
    electronArgs = parsed;
  } catch (error) {
    console.error("Invalid ELECTRON_CLI_ARGS:", error);
    process.exit(1);
  }
}

electronArgs = electronArgs.filter((argument) => !argument.startsWith("--user-data-dir="));
electronArgs = electronArgs.filter((argument) => argument !== "--disable-gpu");
electronArgs.push(`--user-data-dir=${devUserData}`);

const viteArgs = [electronViteCli, "dev", "--watch"];
if (process.platform === "win32") viteArgs.push("--noSandbox");
viteArgs.push("--", ...electronArgs);

const childEnvironment = { ...process.env, MICROLINK_DEV_USER_DATA: devUserData };
if (compatibleNode) {
  const currentPath = childEnvironment.PATH || childEnvironment.Path || "";
  const otherDirectories = currentPath.split(path.delimiter).filter((directory) =>
    (process.platform === "win32" ? directory.toLowerCase() : directory) !==
    (process.platform === "win32" ? compatibleNode.directory.toLowerCase() : compatibleNode.directory)
  );
  childEnvironment.PATH = [compatibleNode.directory, ...otherDirectories].join(path.delimiter);
  childEnvironment.MICROLINK_NODE_RUNTIME = compatibleNode.path;
  console.info(`Using compatible Node.js ${compatibleNode.version}`);
}

const child = spawn(compatibleNode?.path || process.execPath, viteArgs, {
  cwd: projectRoot,
  env: childEnvironment,
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error("Could not start electron-vite:", error);
  process.exitCode = 1;
});
child.on("close", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
