export const BRAND_COLOR = "#182422";
export const BRAND_ACCENT = "#147D83";
export const BRAND_IMAGE = "/brand/liubowen-astrolabe-thin.svg";
export const BRAND_COMPACT_IMAGE = "/brand/liubowen-astrolabe-compact.svg";
export const BRAND_RASTER_IMAGE = "/brand/liubowen-astrolabe.png";
export const BRAND_ICON_IMAGE = "/brand/liubowen-astrolabe-icon.png";

// 刘伯温「北极星仪」官方标志（外周天开环 + 倾角黄道环 + 紫微四芒帝星 + 青玉星枢），全平台共用同一几何定义。
export function brandSvg(strokeWidth = 3.4, ringColor = BRAND_COLOR, starColor = BRAND_ACCENT) {
  const dotR = strokeWidth >= 5 ? 4.8 : 4.0;
  const sw2 = Number((strokeWidth * 0.85).toFixed(2));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none">
  <path d="M104.8 53.8A42 42 0 1 1 83.7 26.9" fill="none" stroke="${ringColor}" stroke-width="${strokeWidth}" stroke-linecap="round"/>
  <ellipse cx="64" cy="64" rx="53" ry="20.5" transform="rotate(-34 64 64)" fill="none" stroke="${ringColor}" stroke-width="${sw2}" stroke-opacity="0.76"/>
  <path d="M64 41C65.6 55.6 70.6 62.4 83.5 64C70.6 65.6 65.6 72.4 64 87C62.4 72.4 57.4 65.6 44.5 64C57.4 62.4 62.4 55.6 64 41Z" fill="${starColor}"/>
  <circle cx="97.8" cy="38.8" r="${dotR}" fill="${starColor}"/>
</svg>\n`;
}
