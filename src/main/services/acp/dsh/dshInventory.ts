import { readFile } from "node:fs/promises";
import path from "node:path";

/** Bundles registered in the `acp` profile manifest dsh writes for MicroLink. */
export async function readDeepSeekProfileBundles(dshHome: string): Promise<string[]> {
  try {
    const manifest = JSON.parse(await readFile(path.join(dshHome, "profiles", "acp", "package.json"), "utf8")) as {
      dsh?: { profile?: { bundles?: unknown } };
    };
    const bundles = manifest.dsh?.profile?.bundles;
    if (!Array.isArray(bundles)) return [];
    return [...new Set(bundles.filter((entry): entry is string => typeof entry === "string" && entry.length <= 180))];
  } catch {
    // An uninitialized DeepSeek profile has no readable bundle inventory yet.
    return [];
  }
}
