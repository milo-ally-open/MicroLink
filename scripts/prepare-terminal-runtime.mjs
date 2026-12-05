import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const moduleRoot = path.join(projectRoot, "node_modules", "node-pty");
const prebuildRoot = path.join(moduleRoot, "prebuilds", `${process.platform}-${process.arch}`);

function requireFiles(root, files, label) {
  const missing = files.filter((file) => !existsSync(path.join(root, file)));
  if (missing.length) throw new Error(`${label} is incomplete. Missing: ${missing.join(", ")}. Run npm ci and retry.`);
}

if (process.platform === "win32") {
  requireFiles(prebuildRoot, ["conpty.node", "conpty_console_list.node", "pty.node", "winpty-agent.exe", "winpty.dll", "conpty/conpty.dll", "conpty/OpenConsole.exe"], "node-pty Windows runtime");
  console.info(`Using the bundled node-pty ${process.arch} binaries. No system Node.js, Python, or Visual Studio build tools are required to package Windows.`);
} else if (process.platform === "darwin") {
  requireFiles(prebuildRoot, ["pty.node", "spawn-helper"], "node-pty macOS runtime");
  console.info(`Using the bundled node-pty ${process.arch} binaries.`);
} else if (process.platform === "linux") {
  const nativePty = path.join(moduleRoot, "build", "Release", "pty.node");
  if (!existsSync(nativePty)) {
    const npmCli = process.env.npm_execpath;
    if (!npmCli) throw new Error("The Linux terminal runtime needs node-gyp. Run this script through npm so it can build node-pty.");
    console.info("Building the Linux node-pty N-API module for the current architecture…");
    const build = spawnSync(process.execPath, [npmCli, "rebuild", "node-pty"], { cwd: projectRoot, env: process.env, stdio: "inherit", windowsHide: true });
    if (build.error) throw build.error;
    if (build.status !== 0) throw new Error(`Could not build the Linux terminal runtime (npm exited with ${build.status ?? "a signal"}). Install the platform C++ build tools and retry.`);
  }
  requireFiles(path.join(moduleRoot, "build", "Release"), ["pty.node"], "node-pty Linux runtime");
  console.info(`Using the Linux node-pty N-API module for ${process.arch}.`);
} else {
  throw new Error(`The integrated terminal does not support ${process.platform} yet.`);
}
