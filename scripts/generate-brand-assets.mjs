import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, "src", "renderer", "src", "assets");
const symbolSvg = await sharp(path.join(assets, "brand-symbol.svg"))
  .resize(256, 256)
  .png()
  .toBuffer();
// Keep the original mark as a transparent cutout. The glass treatment lives
// on the strokes themselves so Windows can composite it over any wallpaper.
const iconSvgPath = path.join(assets, "app-icon-glass.svg");
const iconSvg = await sharp(iconSvgPath).png().toBuffer();
const iconPng = await sharp(iconSvg).resize(512, 512).png().toBuffer();
await Promise.all([
  sharp(symbolSvg).png().toFile(path.join(assets, "brand-mark.png")),
  sharp(iconPng).png().toFile(path.join(assets, "app-icon-rounded.png"))
]);

// Multi-resolution PNG frames retain alpha and keep Explorer, taskbar,
// installer, tray, and titlebar icons sharp at their native display sizes.
const frameSizes = [16, 24, 32, 48, 64, 128, 256];
const frames = await Promise.all(frameSizes.map((size) => sharp(iconPng).resize(size, size).png().toBuffer()));
const header = Buffer.alloc(6 + frames.length * 16);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // icon resource
header.writeUInt16LE(frames.length, 4); // image count
let dataOffset = header.length;
frames.forEach((frame, index) => {
  const entryOffset = 6 + index * 16;
  const size = frameSizes[index];
  header.writeUInt8(size === 256 ? 0 : size, entryOffset);
  header.writeUInt8(size === 256 ? 0 : size, entryOffset + 1);
  header.writeUInt8(0, entryOffset + 2); // palette
  header.writeUInt8(0, entryOffset + 3); // reserved
  header.writeUInt16LE(1, entryOffset + 4); // color planes
  header.writeUInt16LE(32, entryOffset + 6); // bits per pixel
  header.writeUInt32LE(frame.length, entryOffset + 8);
  header.writeUInt32LE(dataOffset, entryOffset + 12);
  dataOffset += frame.length;
});
await import("node:fs/promises").then(({ writeFile }) => writeFile(path.join(assets, "app-icon-glass.ico"), Buffer.concat([header, ...frames])));
console.log("Generated transparent glass Vibe Studio mark and multi-resolution desktop icons.");
