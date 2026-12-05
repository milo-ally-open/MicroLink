import path from "node:path";

/** Windows Desktop install locations; its CLI wrapper owns its Electron runtime. */
export function deepSeekDesktopWindowsCliCandidates(
  localAppData: string,
  programFiles: string,
  registeredInstallLocations: readonly string[] = []
): string[] {
  const roots = [
    ...registeredInstallLocations.filter((value) => value.trim()),
    path.win32.join(localAppData, "Programs", "DeepSeek Harness"),
    path.win32.join(localAppData, "DeepSeek Harness"),
    path.win32.join(programFiles, "DeepSeek Harness")
  ];
  const seen = new Set<string>();
  return roots.flatMap((root) => ["dsh.cmd", "dsh.exe"].map((entry) =>
    path.win32.join(root, "resources", "runtime", "cli", "bin", entry)
  )).filter((candidate) => {
    const key = candidate.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
