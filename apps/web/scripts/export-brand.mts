import { writeFile } from "node:fs/promises";
import sharp from "sharp";
import { brandSvg, BRAND_IMAGE, BRAND_COMPACT_IMAGE, BRAND_RASTER_IMAGE, BRAND_ICON_IMAGE } from "../lib/brand";

const source = Buffer.from(brandSvg());
await writeFile(`public${BRAND_IMAGE}`, source);
await writeFile(`public${BRAND_COMPACT_IMAGE}`, brandSvg(6.4));
await sharp(source, { density: 288 }).resize(512).png().toFile(`public${BRAND_RASTER_IMAGE}`);
await sharp(source, { density: 144 }).resize(180).flatten({ background: "#ffffff" }).png().toFile("app/apple-icon.png");

// ICO directory entries embed lossless PNGs at their native small-icon sizes.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => {
  // Optical weights preserve the same geometry when there are few available pixels.
  const icon = Buffer.from(brandSvg(size === 16 ? 9 : size === 32 ? 6.4 : 4));
  return sharp(icon).resize(size).flatten({ background: "#ffffff" }).ensureAlpha().png().toBuffer();
}));
await writeFile(`public${BRAND_ICON_IMAGE}`, images[1]);
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((image, index) => {
  const entry = 6 + index * 16;
  header[entry] = sizes[index];
  header[entry + 1] = sizes[index];
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
await writeFile("app/favicon.ico", Buffer.concat([header, ...images]));
