# Jianlian Identity

Two opposing open links form a forward-facing channel. The mark is intentionally
an abstract symbol, not a modified Chinese character. The wordmark remains legible
standard Chinese. This design has not undergone trademark clearance.

- Master geometry: `lib/brand.ts`, 64-unit grid, two filled paths.
- Primary color: petrol cyan `#147d83`; use black or white for one-color work.
- Minimum digital symbol size: 16px; 24px or larger is preferred.
- Clear space: at least 8 grid units beyond the symbol's outermost edge.
- Keep the paths, proportions, and negative space intact. Do not stretch or rotate.
- Fixed brand/heading: Noto Sans SC 600. UI: Geist/system Chinese sans. Data: Geist Mono.
- `jianlian-mark.svg` is the vector master export; the PNG has a transparent background.
- White and black SVG exports are provided for reverse and monochrome use.
- Favicon and Apple touch icon are generated from the same geometry.

Regenerate exports from `apps/web`:

```sh
node --import tsx scripts/export-brand.mts
```

The initial concept was generated with GPT Image and rebuilt as precise SVG paths.
Production checks cover light/dark backgrounds, mobile/desktop, and small icons.
