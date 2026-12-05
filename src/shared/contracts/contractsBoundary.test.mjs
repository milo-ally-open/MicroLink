import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const sourceRoots = ["src/main", "src/preload", "src/renderer", "src/shared"];

async function listSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(file);
    return /\.(?:ts|tsx|mts|cts)$/.test(entry.name) ? [file] : [];
  }));
  return nested.flat();
}

test("application, protocol, and UI source imports feature contracts instead of the compatibility barrel", async () => {
  const files = (await Promise.all(sourceRoots.map((directory) => listSourceFiles(path.join(root, directory))))).flat();
  const violations = [];
  for (const file of files) {
    if (file === path.join(root, "src/shared/types.ts")) continue;
    const source = await readFile(file, "utf8");
    if (/\bfrom\s*["'][^"']*(?:@shared\/types|shared\/types(?:\.ts)?)["']/.test(source) || /import\(["'][^"']*shared\/types(?:\.ts)?["']\)/.test(source)) {
      violations.push(path.relative(root, file));
    }
  }
  assert.deepEqual(violations, [], "Internal imports should state which feature contract boundary they consume.");
});

test("IPC handlers depend on runtime and application ports, not ACP implementation classes", async () => {
  const handler = await readFile(path.join(root, "src/main/ipc/registerHandlers.ts"), "utf8");
  const runtime = await readFile(path.join(root, "src/main/services/acp/AcpManager.ts"), "utf8");
  assert.match(handler, /application\/ports\/AcpRuntimePort/);
  assert.doesNotMatch(handler, /services\/acp\/AcpManager/);
  assert.match(runtime, /application\/ports\/AcpRuntimePort/);
  assert.doesNotMatch(runtime, /from ["'][^"']*\/ipc\//);
});
