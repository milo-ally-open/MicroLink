export default {
  appId: "com.microlink.desktop",
  productName: "MicroLink",
  artifactName: "MicroLink-${version}-setup-${arch}.${ext}",
  directories: { output: "release" },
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
    { from: "build/app-runtime", to: "node-runtime" }
  ],
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "src/renderer/src/assets/app-icon.ico"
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
