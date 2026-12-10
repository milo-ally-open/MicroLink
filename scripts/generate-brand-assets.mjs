import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets = path.join(root, "src", "renderer", "src", "assets");
const symbolSvg = await sharp(path.join(assets, "brand-symbol.svg"))
  .resize(256, 256)
  .png()
  .toBuffer();
// The generated source is the approved black glass tile with the original
// woven mark. Keep this source in assets so every platform rebuild uses it.
const symbolCenter = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><circle cx="256" cy="256" r="8" fill="#fff"/></svg>`);
const iconPng = await sharp(path.join(assets, "app-icon-glass-generated.png"))
  .resize(512, 512, { fit: "cover" })
  .composite([{ input: symbolCenter }])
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
console.log("Generated Vibe Studio black-and-white glass brand symbol and desktop icons.");
