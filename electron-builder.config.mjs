import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const releasePlatforms = { win32: "win", darwin: "mac", linux: "linux" };
const releasePlatform = releasePlatforms[process.platform];
if (!releasePlatform) throw new Error(`VibeStudio packaging is not configured for ${process.platform}.`);
const platformOptions = {
  win32: {
    win: {
      target: [{ target: "nsis", arch: ["x64"] }],
      icon: "src/renderer/src/assets/app-icon-glass.ico",
      artifactName: "Vibe-Studio-${version}-setup-${arch}.${ext}"
    },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      installerIcon: "src/renderer/src/assets/app-icon-glass.ico",
      uninstallerIcon: "src/renderer/src/assets/app-icon-glass.ico",
      installerHeaderIcon: "src/renderer/src/assets/app-icon-glass.ico",
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: "Vibe Studio",
      runAfterFinish: true,
      deleteAppDataOnUninstall: false,
      include: "scripts/win/installer.nsh"
    }
  },
  darwin: {
    mac: {
      target: [{ target: "dmg" }],
      artifactName: "Vibe-Studio-${version}-${arch}.${ext}"
    }
  },
  linux: {
    linux: {
      target: [{ target: "AppImage" }, { target: "deb" }],
      artifactName: "Vibe-Studio-${version}-${arch}.${ext}",
      desktopName: "Vibe Studio",
      category: "Utility"
    }
  }
}[process.platform];
if (!platformOptions) throw new Error(`VibeStudio packaging is not configured for ${process.platform}.`);

export default {
  appId: "com.vibestudio.desktop",
  productName: "Vibe Studio",
  executableName: "VibeStudio",
  artifactName: "Vibe-Studio-${version}-setup-${arch}.${ext}",
  directories: { output: `release/${releasePlatform}` },
  files: ["dist/**", "package.json", "!node_modules/node-pty/prebuilds/**/*.pdb"],
  asar: true,
  // Runtime dependencies are required in every release; never ship a build
  // that merely warned about and omitted a missing production package.
  allowMissingDependencies: false,
  // Maximum compression adds build time without a meaningful installer-size
  // reduction. Normal compression keeps validated releases practical to rebuild.
  compression: "normal",
  // The MCP service process runs under Node, which cannot load its entry from
  // Electron's asar archive. Keep that generated process entry outside the archive.
  asarUnpack: ["dist/main/*.mjs", "node_modules/node-pty/prebuilds/**", "node_modules/node-pty/build/Release/**"],
  npmRebuild: false,
  // VibeStudio uses Electron's bundled Node runtime for its own fixed worker
  // scripts, so packaged ACP connections do not require a system Node.js.
  // Keep RunAsNode enabled while disabling environment-driven Node injection
  // and inspector startup in production builds.
  electronFuses: {
    runAsNode: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false
  },
  extraResources: [
    { from: "build/codex-acp-runtime/node_modules", to: "codex-acp-runtime/node_modules" },
    { from: "assets/bundled-skills", to: "vibe-studio-skills" },
    { from: "assets/bundled-plugins", to: "vibe-studio-plugins" },
    { from: "src/renderer/src/assets/notification-chime.wav", to: "notification-chime.wav" },
    ...(process.platform === "win32" ? [{ from: "src/renderer/src/assets/app-icon-glass.ico", to: "app-icon-glass.ico" }] : []),
    { from: "src/main/services/acp/dsh/configuration/dsh-acp.patch.yml", to: "dsh-acp.patch.yml" },
    { from: "src/main/services/acp/dsh/configuration/dsh-agent-capability-policy.mjs", to: "dsh-agent-capability-policy.mjs" }
  ],
  ...platformOptions
};
