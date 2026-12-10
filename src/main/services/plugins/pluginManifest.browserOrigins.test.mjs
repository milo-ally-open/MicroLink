import test from "node:test";
import assert from "node:assert/strict";
import { parsePluginManifest } from "./pluginManifest.ts";

const packageFields = { name: "@vibestudio/tg-learning", version: "0.2.0", main: "index.mjs" };
const manifest = {
  apiVersion: 1,
  packageContractVersion: 1,
  id: "tg-learning",
  name: "TG Learning",
  description: "Learning workspace",
  icon: "globe",
  panels: [{ id: "learning", title: "Learning", description: "", icon: "globe", entry: "renderer/index.html" }]
};

test("plugin browserOrigins accepts and normalizes HTTPS origins", () => {
  const parsed = parsePluginManifest({ ...manifest, browserOrigins: ["https://tg.zcst.edu.cn", "https://tg.zcst.edu.cn/"] }, packageFields);
  assert.deepEqual(parsed.browserOrigins, ["https://tg.zcst.edu.cn"]);
});

test("plugin browserOrigins rejects non-origin URL parts and non-HTTPS schemes", () => {
  for (const browserOrigins of [
    ["http://tg.zcst.edu.cn"],
    ["https://user:password@tg.zcst.edu.cn"],
    ["https://tg.zcst.edu.cn/path"],
    ["https://tg.zcst.edu.cn?token=value"],
    ["https://tg.zcst.edu.cn#section"]
  ]) {
    assert.throws(() => parsePluginManifest({ ...manifest, browserOrigins }, packageFields), /browserOrigins/);
  }
});
