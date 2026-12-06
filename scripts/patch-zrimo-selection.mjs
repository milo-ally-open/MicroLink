import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const viewerPath = path.join(projectRoot, "node_modules", "@zrimo", "viewer", "dist", "spreadsheet-viewport.js");
const original = await readFile(viewerPath, "utf8");

// In @zrimo/viewer 0.1.2, selection coordinates exempt the first non-frozen
// band from scrolling, unlike hit-testing and rendering. Keep the app's
// spreadsheet selection overlay aligned until the upstream package fixes it.
const replacements = [
  [
    "(column <= freezeColumns + 1 ? 0 : this.#root.scrollLeft / zoom)",
    "(column <= freezeColumns ? 0 : this.#root.scrollLeft / zoom)",
  ],
  [
    "(row <= freezeRows + 1 ? 0 : this.#root.scrollTop / zoom)",
    "(row <= freezeRows ? 0 : this.#root.scrollTop / zoom)",
  ],
];

let patched = original;
let changed = false;
for (const [before, after] of replacements) {
  const beforeCount = patched.split(before).length - 1;
  const afterCount = patched.split(after).length - 1;
  if (beforeCount === 1) {
    patched = patched.replace(before, after);
    changed = true;
  } else if (beforeCount !== 0 || afterCount !== 1) {
    throw new Error(`Unexpected @zrimo/viewer spreadsheet selection code; expected one occurrence of: ${before}`);
  }
}

if (changed) await writeFile(viewerPath, patched, "utf8");
console.log(changed
  ? "Patched @zrimo/viewer so selection coordinates scroll the first non-frozen row and column."
  : "@zrimo/viewer spreadsheet selection fix is already applied.");
