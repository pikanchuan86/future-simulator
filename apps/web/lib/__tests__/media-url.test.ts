import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeMediaUrl } from "../hermes";

test("sanitizeMediaUrl allows safe https/http and raster base64 data URLs", () => {
  assert.equal(sanitizeMediaUrl("https://cdn.example.com/chart.png"), "https://cdn.example.com/chart.png");
  assert.equal(sanitizeMediaUrl("http://example.com/a.webp"), "http://example.com/a.webp");
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(sanitizeMediaUrl(png), png);
});

test("sanitizeMediaUrl blocks SVG XSS, local paths, markdown breakout, unaligned base64, and >2MB UTF-8", () => {
  assert.equal(sanitizeMediaUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), null);
  assert.equal(sanitizeMediaUrl("/api/hermes-media/a.png"), null);
  assert.equal(sanitizeMediaUrl("/Users/demo/secret.png"), null);
  assert.equal(sanitizeMediaUrl("file:///etc/passwd"), null);
  assert.equal(sanitizeMediaUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeMediaUrl("https://example.com/a.png)![x](https://evil.com"), null);
  assert.equal(sanitizeMediaUrl("https://user:pass@example.com/a.png"), null);
  assert.equal(sanitizeMediaUrl("data:image/png;base64,ABC"), null);
  assert.equal(sanitizeMediaUrl("https://example.com/" + "测".repeat(700_000)), null);
});
