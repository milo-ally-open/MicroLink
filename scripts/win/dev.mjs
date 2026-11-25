import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(scriptPath), "..", "..");
const nodeModules = path.join(projectRoot, "node_modules");
const electronViteCli = path.join(nodeModules, "electron-vite", "bin", "electron-vite.js");
const defaultDevUserData = path.join(projectRoot, ".dev-microlink-data");
const legacyDevUserData = path.join(projectRoot, ".dev-user-data");
const args = process.argv.slice(2);
const restoreWatchMode = args[0] === "--microlink-restore-watch";
const elevatedMode = args.includes("--microlink-dev-elevated");

function diagnosticError(error) {
  const value = error instanceof Error ? error.stack || error.message : String(error);
  return /[^\x09\x0a\x0d\x20-\x7e]/.test(value)
    ? "Error details were omitted because the source message is not in English."
    : value;
}

const powershellPath = path.join(process.env.WINDIR || process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const icaclsPath = path.join(process.env.WINDIR || process.env.SystemRoot || "C:\\Windows", "System32", "icacls.exe");

function powershellLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function runPowerShell(source, { windowsHide = false } = {}) {
  const encoded = Buffer.from(source, "utf16le").toString("base64");
  const result = spawnSync(powershellPath, [
    "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded
  ], { cwd: projectRoot, encoding: "utf8", windowsHide });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || "").trim();
    throw new Error(details || `Windows PowerShell exited with code ${result.status}.`);
  }
  return (result.stdout || "").trim();
}

function requestWindowsElevation() {
  const language = (Intl.DateTimeFormat().resolvedOptions().locale || "en").toLowerCase();
  const copy = language.startsWith("zh")
    ? {
        title: "MicroLink 开发模式权限确认",
        message: "开发版将请求管理员权限。为避免 Electron 和 Harness 子进程被 Windows 降回低权限，启动器会临时提高项目 node_modules 中程序的完整性级别，并在退出时恢复。开发版及由它启动的 Agent 可以修改此账户有权限访问的文件；外部工具仍受自身 Windows 权限限制。\n\n是否继续？接下来 Windows 会显示 UAC 确认。"
      }
    : language.startsWith("ja")
      ? {
          title: "MicroLink 開発モードの権限確認",
          message: "開発版は管理者権限を要求します。Electron と Harness の子プロセスが Windows によって低い権限へ戻されないよう、プロジェクトの node_modules 内の実行ファイルの整合性レベルを一時的に引き上げ、終了時に復元します。開発版と起動した Agent は、このアカウントがアクセスできるファイルを変更できます。外部ツールはそれぞれの Windows 権限に従います。\n\n続行しますか？次に Windows の UAC 確認が表示されます。"
        }
      : {
          title: "MicroLink development permission confirmation",
          message: "The development app will request Administrator access. To prevent Windows from lowering Electron and Harness child processes, executables in this project's node_modules will be temporarily raised to High Integrity and restored on exit. The app and Agents it starts can modify files this account can access; external tools remain subject to their own Windows permissions.\n\nContinue? Windows will show a UAC prompt next."
        };
  const encodedTitle = JSON.stringify(copy.title).replaceAll("'", "''");
  const encodedMessage = JSON.stringify(copy.message).replaceAll("'", "''");
  const commandLine = `\"${scriptPath.replaceAll('"', '\\"')}\" --microlink-dev-elevated`;
  const source = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$title = ConvertFrom-Json '${encodedTitle}'
$message = ConvertFrom-Json '${encodedMessage}'
$choice = [System.Windows.Forms.MessageBox]::Show($message, $title, [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Warning, [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
if ($choice -ne [System.Windows.Forms.DialogResult]::Yes) { [Console]::Out.WriteLine('CANCELLED'); exit 0 }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { [Console]::Out.WriteLine('CONTINUE'); exit 0 }
try {
  Start-Process -FilePath ${powershellLiteral(process.execPath)} -ArgumentList ${powershellLiteral(commandLine)} -WorkingDirectory ${powershellLiteral(projectRoot)} -Verb RunAs | Out-Null
  [Console]::Out.WriteLine('LAUNCHED')
} catch {
  if ($_.Exception.NativeErrorCode -eq 1223) { [Console]::Out.WriteLine('CANCELLED'); exit 0 }
  throw
}
`;

  let output;
  try {
    output = runPowerShell(source);
  } catch (error) {
    console.error("Could not show the Windows permission prompt:", diagnosticError(error));
    return "CANCELLED";
  }
  const result = output.split(/\r?\n/).at(-1);
  return result === "CONTINUE" ? "CONTINUE" : "CANCELLED_OR_LAUNCHED";
}

const integrityReader = String.raw`
$ErrorActionPreference = 'Stop'
$nativeSource = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class MicroLinkIntegrityLabel {
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "GetNamedSecurityInfoW")]
  private static extern uint GetNamedSecurityInfo(string name, uint objectType, uint securityInfo, IntPtr owner, IntPtr group, IntPtr dacl, out IntPtr sacl, out IntPtr securityDescriptor);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "ConvertSecurityDescriptorToStringSecurityDescriptorW")]
  private static extern bool ConvertSecurityDescriptorToStringSecurityDescriptor(IntPtr securityDescriptor, uint revision, uint securityInfo, out IntPtr sddl, out uint length);
  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern IntPtr LocalFree(IntPtr handle);
  public static string Read(string path) {
    IntPtr sacl, descriptor, sddlPointer;
    uint length;
    uint error = GetNamedSecurityInfo(path, 1, 0x10, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, out sacl, out descriptor);
    if (error != 0) throw new Win32Exception((int)error);
    try {
      if (!ConvertSecurityDescriptorToStringSecurityDescriptor(descriptor, 1, 0x10, out sddlPointer, out length))
        throw new Win32Exception(Marshal.GetLastWin32Error());
      try { return Marshal.PtrToStringUni(sddlPointer); }
      finally { LocalFree(sddlPointer); }
    }
    finally { LocalFree(descriptor); }
  }
}
'@
Add-Type -TypeDefinition $nativeSource -ErrorAction Stop
$root = __NODE_MODULES__
$rows = @()
foreach ($file in Get-ChildItem -LiteralPath $root -Filter '*.exe' -File -Recurse -ErrorAction Stop) {
  $sddl = [MicroLinkIntegrityLabel]::Read($file.FullName)
  if ($sddl -match ';;;LW\)') { $level = 'Low' }
  elseif ($sddl -match ';;;ME\)') { $level = 'Medium' }
  elseif ($sddl -match ';;;MP\)') { $level = 'MediumPlus' }
  elseif ($sddl -match ';;;HI\)') { $level = 'High' }
  else { $level = 'Medium' }
  $rows += [pscustomobject]@{ path = $file.FullName; level = $level }
}
ConvertTo-Json -InputObject @($rows) -Compress -Depth 4
`;

function getIntegrityEntries() {
  const source = integrityReader.replace("__NODE_MODULES__", powershellLiteral(nodeModules));
  const output = runPowerShell(source, { windowsHide: true });
  if (!output) return [];
  const rows = JSON.parse(output);
  return (Array.isArray(rows) ? rows : [rows])
    .filter((row) => row.level === "Low" || row.level === "Medium")
    .map((row) => ({ path: row.path, level: row.level }));
}

function setIntegrityLevel(filePath, level) {
  if (!existsSync(filePath)) return;
  if (!new Set(["Low", "Medium", "High"]).has(level)) throw new Error(`Unexpected integrity level: ${level}`);
  const result = spawnSync(icaclsPath, [filePath, "/setintegritylevel", level, "/C"], {
    encoding: "utf8",
    windowsHide: true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || `icacls exited with code ${result.status}.`).trim());
}

function validateIntegrityEntries(entries) {
  const root = `${path.resolve(nodeModules)}${path.sep}`.toLowerCase();
  for (const entry of entries) {
    const candidate = path.resolve(entry.path);
    if (!candidate.toLowerCase().startsWith(root)) throw new Error(`Refusing to change a file outside node_modules: ${candidate}`);
    if (entry.level !== "Low" && entry.level !== "Medium") throw new Error(`Refusing to restore an unexpected integrity level: ${entry.level}`);
  }
}

function restoreIntegrityState(statePath, state = null) {
  if (!state && existsSync(statePath)) state = JSON.parse(readFileSync(statePath, "utf8"));
  if (!state) return;
  validateIntegrityEntries(state.entries || []);
  for (const entry of state.entries || []) setIntegrityLevel(entry.path, entry.level);
  try { rmSync(statePath, { force: true }); } catch { }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === "EPERM"; }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function restoreWatch(statePath, ownerPid) {
  if (!existsSync(statePath)) return;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  const expectedPid = Number(ownerPid || state.ownerPid);
  while (isProcessAlive(expectedPid)) await delay(750);
  try { restoreIntegrityState(statePath, state); }
  catch (error) { console.error("Could not restore temporary executable labels:", diagnosticError(error)); }
}

function getIntegrityStatePath() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "MicroLink", "dev-integrity-restore.json");
}

async function prepareElevatedExecutables() {
  const statePath = getIntegrityStatePath();
  mkdirSync(path.dirname(statePath), { recursive: true });

  if (existsSync(statePath)) {
    const previousState = JSON.parse(readFileSync(statePath, "utf8"));
    if (isProcessAlive(Number(previousState.ownerPid))) {
      throw new Error("An elevated MicroLink development session is already running. Close it before starting another one.");
    }
    restoreIntegrityState(statePath, previousState);
  }

  const entries = getIntegrityEntries();
  if (entries.length === 0) return { statePath: null, entries: [] };
  validateIntegrityEntries(entries);

  const state = { ownerPid: process.pid, entries };
  writeFileSync(statePath, JSON.stringify(state), "utf8");
  const watcher = spawn(process.execPath, [scriptPath, "--microlink-restore-watch", statePath, String(process.pid)], {
    cwd: projectRoot,
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  watcher.unref();

  try {
    for (const entry of entries) setIntegrityLevel(entry.path, "High");
  } catch (error) {
    restoreIntegrityState(statePath, state);
    throw error;
  }
  console.info(`Temporarily raised ${entries.length} bundled executable integrity labels; they will be restored when dev exits.`);
  return { statePath, entries };
}

function compatibleNodeDetails(versionText, nodePath) {
  const match = versionText?.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  const [, major, minor, patch] = match.map(Number);
  const compatible = (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))) ||
    (major === 26 && (minor > 13 || (minor === 13 && patch >= 1))) || major > 26;
  if (!compatible) return null;
  return { path: nodePath, directory: path.dirname(nodePath), version: versionText.trim() };
}

function findCompatibleNode() {
  const directories = [];
  if (process.platform === "win32") {
    const userPath = spawnSync(powershellPath, ["-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetEnvironmentVariable('Path','User')"], {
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
    if (result.status !== 0) continue;
    const compatible = compatibleNodeDetails(result.stdout, candidate);
    if (compatible) return compatible;
  }
  return null;
}

async function runDev() {
  const devUserData = process.env.MICROLINK_DEV_USER_DATA || defaultDevUserData;
  if (path.resolve(devUserData) === path.resolve(defaultDevUserData) &&
      !existsSync(path.join(defaultDevUserData, "microlink.sqlite3")) && existsSync(legacyDevUserData)) {
    cpSync(legacyDevUserData, defaultDevUserData, { recursive: true, force: false });
  }

  // Keep the elevated launcher's Node executable so child processes inherit its token.
  const compatibleNode = compatibleNodeDetails(process.version, process.execPath) || findCompatibleNode();
  let electronArgs = [];
  if (process.env.ELECTRON_CLI_ARGS) {
    try {
      const parsed = JSON.parse(process.env.ELECTRON_CLI_ARGS);
      if (!Array.isArray(parsed) || parsed.some((argument) => typeof argument !== "string")) {
        throw new Error("ELECTRON_CLI_ARGS must be a JSON string array.");
      }
      electronArgs = parsed;
    } catch (error) {
      console.error("Invalid ELECTRON_CLI_ARGS:", diagnosticError(error));
      process.exitCode = 1;
      return;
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

  await new Promise((resolve) => {
    const child = spawn(compatibleNode?.path || process.execPath, viteArgs, {
      cwd: projectRoot,
      env: childEnvironment,
      stdio: "inherit"
    });
    child.on("error", (error) => {
      console.error("Could not start electron-vite:", diagnosticError(error));
      process.exitCode = 1;
      resolve();
    });
    child.on("close", (code, signal) => {
      process.exitCode = code ?? (signal ? 1 : 0);
      resolve();
    });
  });
}

async function main() {
  if (restoreWatchMode) {
    await restoreWatch(args[1], Number(args[2]));
    return;
  }

  if (!existsSync(electronViteCli)) {
    const installCommand = process.platform === "win32" ? "npm.cmd ci" : "npm ci";
    const startCommand = process.platform === "win32" ? "npm.cmd run dev" : "npm run dev";
    console.error(`Development dependencies are missing or incomplete. Close MicroLink, run \`${installCommand}\`, then retry \`${startCommand}\`.`);
    process.exitCode = 1;
    return;
  }

  if (process.platform === "win32" && !elevatedMode) {
    const launch = requestWindowsElevation();
    if (launch !== "CONTINUE") return;
  }

  let integrityState = null;
  try {
    if (process.platform === "win32") integrityState = await prepareElevatedExecutables();
    await runDev();
  } catch (error) {
    console.error("Could not start MicroLink development mode:", diagnosticError(error));
    process.exitCode = 1;
  } finally {
    if (integrityState?.statePath) {
      try { restoreIntegrityState(integrityState.statePath, { entries: integrityState.entries }); }
      catch (error) { console.error("Could not restore temporary executable labels:", diagnosticError(error)); }
    }
  }
}

await main();
