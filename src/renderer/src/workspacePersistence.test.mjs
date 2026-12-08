import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const appSource = await readFile(new URL("./App.tsx", import.meta.url), "utf8");

test("workspace persistence refs are only changed through the application data setter", () => {
  assert.doesNotMatch(appSource, /workspacesRef\.current\s*=/);
});
