import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, "src", "renderer", "src", "assets");
const symbolSvg = await sharp(path.join(assets, "brand-symbol.svg"))
  .resize(256, 256)
  .png()
  .toBuffer();
const iconMark = await sharp(path.join(assets, "app-icon.svg"))
  .resize(284, 284)
  .png()
  .toBuffer();
const iconPixels = Buffer.alloc(512 * 512 * 4);
const insideRoundedSquare = (x, y, inset, radius) => {
  const left = inset;
  const right = 511 - inset;
  const top = inset;
  const bottom = 511 - inset;
  if (x < left || x > right || y < top || y > bottom) return false;
  const cx = x < left + radius ? left + radius : x > right - radius ? right - radius : x;
  const cy = y < top + radius ? top + radius : y > bottom - radius ? bottom - radius : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
};
for (let y = 0; y < 512; y += 1) {
  for (let x = 0; x < 512; x += 1) {
    const index = (y * 512 + x) * 4;
    const outer = insideRoundedSquare(x, y, 27, 132);
    if (!outer) continue;
    const inner = insideRoundedSquare(x, y, 39, 124);
    if (!inner) {
      iconPixels[index] = 218;
      iconPixels[index + 1] = 207;
      iconPixels[index + 2] = 255;
      iconPixels[index + 3] = 190;
      continue;
    }
    const blend = Math.min(1, Math.max(0, (x + y) / 980));
    const glow = Math.max(0, 1 - Math.hypot(x - 105, y - 62) / 430) * 34;
    iconPixels[index] = Math.round(112 - blend * 69 + glow);
    iconPixels[index + 1] = Math.round(91 - blend * 37 + glow);
    iconPixels[index + 2] = Math.round(190 - blend * 104 + glow);
    iconPixels[index + 3] = 255;
  }
}
const baseTile = await sharp(iconPixels, { raw: { width: 512, height: 512, channels: 4 } })
  .png()
  .toBuffer();
const glassSheen = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><path d="M78 188c26-78 91-124 169-132" fill="none" stroke="#fff" stroke-opacity=".24" stroke-width="38" stroke-linecap="round"/><path d="M68 181c23-80 91-130 178-138" fill="none" stroke="#fff" stroke-opacity=".48" stroke-width="3" stroke-linecap="round"/></svg>`);
const iconPng = await sharp(baseTile)
  .composite([
    { input: glassSheen },
    { input: iconMark, left: 114, top: 114 }
  ])
  .png()
  .toBuffer();
await Promise.all([
  sharp(symbolSvg).png().toFile(path.join(assets, "brand-mark.png")),
  sharp(iconPng).png().toFile(path.join(assets, "app-icon-rounded.png"))
]);

// Windows accepts a PNG-compressed 256px frame inside an ICO container.
const frame = await sharp(iconPng).resize(256, 256).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // icon resource
header.writeUInt16LE(1, 4); // image count
header.writeUInt8(0, 6); // 256px width
header.writeUInt8(0, 7); // 256px height
header.writeUInt8(0, 8); // palette
header.writeUInt8(0, 9); // reserved
header.writeUInt16LE(1, 10); // color planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(frame.length, 14);
header.writeUInt32LE(22, 18);
await import("node:fs/promises").then(({ writeFile }) => writeFile(path.join(assets, "app-icon.ico"), Buffer.concat([header, frame])));
console.log("Generated Vibe Studio glass brand symbol and desktop icons.");
