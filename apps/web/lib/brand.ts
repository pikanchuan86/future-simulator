export const BRAND_COLOR = "#182422";
export const BRAND_IMAGE = "/brand/jianlian-fold-thin.svg";
export const BRAND_COMPACT_IMAGE = "/brand/jianlian-fold-compact.svg";
export const BRAND_RASTER_IMAGE = "/brand/jianlian-fold.png";
export const BRAND_ICON_IMAGE = "/brand/jianlian-fold-icon.png";

// The approved folded outline is shared by every size and platform export.
export function brandSvg(strokeWidth = 2.4) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none" stroke="${BRAND_COLOR}" stroke-width="${strokeWidth}" stroke-linecap="butt" stroke-linejoin="miter">
  <path d="M53 59 20 78V113L53 93V41L95 16V72L66 89"/>
  <path d="M66 50V92L107 113"/>
</svg>\n`;
}
