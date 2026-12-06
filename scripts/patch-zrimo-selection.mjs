import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const viewerDist = path.join(projectRoot, "node_modules", "@zrimo", "viewer", "dist");

// @zrimo/viewer 0.1.2 has two selection/rendering geometry defects: selection
// coordinates exempt the first non-frozen band from scrolling, and the CSV
// renderer leaves row/column headers unscaled while the selection layer scales
// them. Keep the app's spreadsheet grid and selection overlay in sync.
const patches = [
  {
    file: path.join(viewerDist, "spreadsheet-viewport.js"),
    replacements: [
      [
        "(column <= freezeColumns + 1 ? 0 : this.#root.scrollLeft / zoom)",
        "(column <= freezeColumns ? 0 : this.#root.scrollLeft / zoom)",
      ],
      [
        "(row <= freezeRows + 1 ? 0 : this.#root.scrollTop / zoom)",
        "(row <= freezeRows ? 0 : this.#root.scrollTop / zoom)",
      ],
    ],
  },
  {
    file: path.join(viewerDist, "adapters", "csv.js"),
    replacements: [
      [
        "    context.fillStyle = \"#f2f4f7\";\n    context.fillRect(0, 0, width, COLUMN_HEADER_HEIGHT);\n    context.fillRect(0, 0, ROW_HEADER_WIDTH, height);",
        "    const scaledRowHeaderWidth = ROW_HEADER_WIDTH * zoom;\n    const scaledColumnHeaderHeight = COLUMN_HEADER_HEIGHT * zoom;\n    context.fillStyle = \"#f2f4f7\";\n    context.fillRect(0, 0, width, scaledColumnHeaderHeight);\n    context.fillRect(0, 0, scaledRowHeaderWidth, height);",
      ],
      [
        "    let columnX = ROW_HEADER_WIDTH - scrollOffsetX * zoom;",
        "    let columnX = scaledRowHeaderWidth - scrollOffsetX * zoom;",
      ],
      [
        "        let cellX = ROW_HEADER_WIDTH - scrollOffsetX * zoom;",
        "        let cellX = scaledRowHeaderWidth - scrollOffsetX * zoom;",
      ],
      [
        "        const y = COLUMN_HEADER_HEIGHT + visibleRow * rowHeight - scrollOffsetY * zoom;",
        "        const y = scaledColumnHeaderHeight + visibleRow * rowHeight - scrollOffsetY * zoom;",
      ],
    ],
  },
];

for (const { file, replacements } of patches) {
  const original = await readFile(file, "utf8");
  let patched = original;
  let changed = false;
  for (const [before, after] of replacements) {
    const beforeCount = patched.split(before).length - 1;
    const afterCount = patched.split(after).length - 1;
    if (beforeCount === 1) {
      patched = patched.replace(before, after);
      changed = true;
    } else if (beforeCount !== 0 || afterCount !== 1) {
      throw new Error(`Unexpected @zrimo/viewer spreadsheet code in ${path.relative(viewerDist, file)}; expected one occurrence of: ${before}`);
    }
  }
  if (changed) await writeFile(file, patched, "utf8");
}

console.log("Patched @zrimo/viewer spreadsheet selection and CSV zoom geometry.");
