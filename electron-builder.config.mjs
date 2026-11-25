import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const releasePlatforms = { win32: "win", darwin: "mac", linux: "linux" };
const releasePlatform = releasePlatforms[process.platform];
if (!releasePlatform) throw new Error(`MicroLink packaging is not configured for ${process.platform}.`);
const runtimeBinary = process.platform === "win32" ? "node.exe" : "node";
const bundledRuntime = path.join(projectRoot, "build", "app-runtime");

export default {
  appId: "com.microlink.desktop",
  productName: "MicroLink",
  artifactName: "MicroLink-${version}-setup-${arch}.${ext}",
  directories: { output: `release/${releasePlatform}` },
  files: ["dist/**", "package.json"],
  asar: true,
  // ACP Harnesses are spawned by the bundled Node runtime, which cannot read
  // modules from Electron's app.asar archive. Keep their complete runtime
  // dependency tree on disk beside app.asar.
  asarUnpack: ["node_modules/**"],
  npmRebuild: false,
  extraResources: [
    { from: "src/main/services/acp/dsh/dsh-acp.patch.yml", to: "dsh-acp.patch.yml" },
    { from: "src/main/services/acp/dsh/dsh-agent-capability-policy.mjs", to: "dsh-agent-capability-policy.mjs" },
    ...(existsSync(path.join(bundledRuntime, "bin", runtimeBinary)) ? [{ from: bundledRuntime, to: "node-runtime" }] : [])
  ],
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "src/renderer/src/assets/app-icon.ico",
    artifactName: "MicroLink-${version}-setup-${arch}.${ext}"
  },
  mac: {
    target: [{ target: "dmg" }],
    artifactName: "MicroLink-${version}-${arch}.${ext}"
  },
  linux: {
    target: [{ target: "AppImage" }, { target: "deb" }],
    artifactName: "MicroLink-${version}-${arch}.${ext}",
    desktopName: "MicroLink",
    category: "Utility"
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "MicroLink",
    runAfterFinish: false,
    deleteAppDataOnUninstall: false
  }
};
