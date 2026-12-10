import { cp, lstat, mkdir, readlink, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

async function collectUserDataManifest(root: string): Promise<Map<string, string>> {
  const manifest = new Map<string, string>();
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      const relativePath = path.relative(root, absolutePath).replaceAll(path.sep, "/");
      if (entry.isSymbolicLink()) manifest.set(relativePath, `link:${await readlink(absolutePath)}`);
      else if (entry.isDirectory()) {
        manifest.set(relativePath, "directory");
        await visit(absolutePath);
      } else if (entry.isFile()) manifest.set(relativePath, `file:${(await lstat(absolutePath)).size}`);
    }
  };
  await visit(root);
  return manifest;
}

/** Migrate legacy profiles once, verify the copy, and retain the original as a recovery copy. */
export async function prepareUserDataDirectory(target: string, legacyPaths: string[]): Promise<string | null> {
  const migrationMarker = path.join(target, ".vibestudio-user-data.json");
  await mkdir(target, { recursive: true });
  if (existsSync(migrationMarker)) return null;

  const hasDatabase = ["vibestudio.sqlite3", "microlink.sqlite3", "tongpin.sqlite3"]
    .some((database) => existsSync(path.join(target, database)));
  const candidates = legacyPaths.filter((candidate) => existsSync(candidate) && path.resolve(candidate).toLowerCase() !== path.resolve(target).toLowerCase());
  const legacyPath = hasDatabase ? undefined : candidates.find((candidate) =>
    ["vibestudio.sqlite3", "microlink.sqlite3", "tongpin.sqlite3"].some((database) => existsSync(path.join(candidate, database)))
  ) ?? candidates[0];

  if (legacyPath) {
    await cp(legacyPath, target, { recursive: true, force: true, preserveTimestamps: true });
    const sourceManifest = await collectUserDataManifest(legacyPath);
    const targetManifest = await collectUserDataManifest(target);
    for (const [relativePath, expected] of sourceManifest) {
      if (targetManifest.get(relativePath) !== expected) {
        throw new Error(`User data migration verification failed at ${relativePath}; the original data remains at ${legacyPath}.`);
      }
    }
  }

  await writeFile(migrationMarker, JSON.stringify({ source: legacyPath ?? null, verifiedAt: new Date().toISOString(), sourcePreserved: true }, null, 2), "utf8");
  return legacyPath ?? null;
}
