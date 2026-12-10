import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";
import { brandSvg, BRAND_IMAGE, BRAND_COMPACT_IMAGE, BRAND_ICON_IMAGE } from "../brand";

test("standard and compact marks retain the approved astrolabe geometry", async () => {
  assert.equal(await readFile(`public${BRAND_IMAGE}`, "utf8"), brandSvg());
  assert.equal(await readFile(`public${BRAND_COMPACT_IMAGE}`, "utf8"), brandSvg(6.2));
});

test("thin mark has transparent margins and visible astrolabe linework", async () => {
  const { data, info } = await sharp(Buffer.from(brandSvg())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 128);
  assert.equal(info.height, 128);
  let ink = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) ink++;
  assert.ok(ink > 1200 && ink < 4200, `unexpected line density: ${ink}`);
  assert.equal(data[3], 0);
  assert.equal(data[data.length - 1], 0);
});

test("browser icon has a white background and the optical-size astrolabe mark", async () => {
  const { data, info } = await sharp(`public${BRAND_ICON_IMAGE}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [32, 32]);
  assert.deepEqual([...data.subarray(0, 4)], [255, 255, 255, 255]);
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) < 170) ink++;
  assert.ok(ink > 100 && ink < 420, `unexpected icon line density: ${ink}`);
});
