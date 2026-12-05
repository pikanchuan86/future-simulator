import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BRAND_RASTER_IMAGE } from "@/lib/brand";

export const alt = "建联 · 未来模拟器";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const logo = await readFile(join(process.cwd(), "public", BRAND_RASTER_IMAGE));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#f7f9fc",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", marginBottom: 24 }}>
          {/* ImageResponse renders embedded image bytes without the browser optimizer. */}
          <img src={`data:image/png;base64,${logo.toString("base64")}`} width={200} height={200} alt="" />
        </div>
        <div
          style={{
            fontSize: 56,
            fontWeight: 700,
            color: "#1c1b1a",
            letterSpacing: 0,
          }}
        >
          建联 · 未来模拟器
        </div>
        <div
          style={{
            marginTop: 20,
            fontSize: 28,
            color: "#52525b",
            maxWidth: 800,
            textAlign: "center",
            lineHeight: 1.4,
          }}
        >
          从当下的线索，看见未来的可能。
        </div>
      </div>
    ),
    { ...size },
  );
}
