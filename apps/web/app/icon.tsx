import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { BRAND_ICON_IMAGE } from "@/lib/brand";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default async function Icon() {
  const logo = await readFile(join(process.cwd(), "public", BRAND_ICON_IMAGE));
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#ffffff",
          borderRadius: 7,
        }}
      >
        {/* Icon responses embed source bytes directly. */}
        <img src={`data:image/png;base64,${logo.toString("base64")}`} width={32} height={32} alt="" />
      </div>
    ),
    { ...size },
  );
}
