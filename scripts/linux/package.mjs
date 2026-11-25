import { copyFile, mkdir, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const buildResources = path.join(projectRoot, "build");
const iconSource = path.join(projectRoot, "src", "renderer", "src", "assets", "brand-mark.png");
const electronBuilder = path.join(projectRoot, "node_modules", "electron-builder", "cli.js");

function diagnosticError(error) {
  const value = error instanceof Error ? error.stack || error.message : String(error);
  return /[^\x09\x0a\x0d\x20-\x7e]/.test(value)
    ? "Error details were omitted because the source message is not in English."
    : value;
}

function run(command, args, label) {
  console.info(`\n${label}`);
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}.`);
}

async function main() {
  if (process.platform !== "linux") throw new Error("Build Linux packages on a Linux host.");
  await access(path.join(projectRoot, "package-lock.json"));
  await access(electronBuilder);
  await mkdir(buildResources, { recursive: true });
  await copyFile(iconSource, path.join(buildResources, "icon.png"));
  run("npm", ["run", "build"], "Build MicroLink resources");
  run(process.execPath, [electronBuilder, "--config", "electron-builder.config.mjs", "--linux", "AppImage", "deb"], "Build Linux packages");
  console.info(`\nLinux packages created in ${path.join(projectRoot, "release", "linux")}`);
}

main().catch((error) => {
  console.error("Linux packaging failed:", diagnosticError(error));
  process.exitCode = 1;
});
