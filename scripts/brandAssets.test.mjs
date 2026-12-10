import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, "src", "renderer", "src", "assets");

test("desktop glass mark has a transparent canvas instead of a black tile", async () => {
  const iconPath = path.join(assets, "app-icon-rounded.png");
  const { data, info } = await sharp(iconPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 512);
  assert.equal(info.height, 512);
  for (const [x, y] of [[0, 0], [511, 0], [0, 511], [511, 511], [256, 20], [20, 256]]) {
    assert.equal(data[(y * info.width + x) * 4 + 3], 0, `canvas pixel ${x},${y} must stay transparent`);
  }
  assert.ok(data.some((value, index) => index % 4 === 3 && value > 200), "glass mark should remain visibly opaque");
});

test("Windows icon contains alpha-preserving frames at native shell sizes", async () => {
  const ico = await readFile(path.join(assets, "app-icon-glass.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  const count = ico.readUInt16LE(4);
  assert.deepEqual(Array.from({ length: count }, (_, index) => {
    const size = ico.readUInt8(6 + index * 16);
    return size === 0 ? 256 : size;
  }), [16, 24, 32, 48, 64, 128, 256]);

  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const { data, info } = await sharp(ico.subarray(offset, offset + length)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, index === count - 1 ? 256 : ico.readUInt8(entry));
    assert.equal(data[3], 0, `ICO frame ${index} should preserve outside transparency`);
  }
});

test("installer, shortcut, and app window all use the generated Windows icon", async () => {
  const builder = await readFile(path.join(root, "electron-builder.config.mjs"), "utf8");
  const main = await readFile(path.join(root, "src", "main", "index.ts"), "utf8");
  const installer = await readFile(path.join(root, "scripts", "win", "installer.nsh"), "utf8");
  for (const key of ["installerIcon", "uninstallerIcon", "installerHeaderIcon"]) assert.match(builder, new RegExp(`${key}: \\"src/renderer/src/assets/app-icon-glass\\.ico\\"`));
  assert.match(main, /icon:\s*process\.platform\s*===\s*"win32"/);
  assert.match(installer, /CreateShortCut .*\\resources\\app-icon-glass\.ico/);
});
