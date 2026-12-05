import Image from "next/image";
import { BRAND_COMPACT_IMAGE, BRAND_IMAGE } from "@/lib/brand";

export function BrandMark({ size = 32, className }: {
  size?: number;
  className?: string;
}) {
  return (
    <Image src={size <= 32 ? BRAND_COMPACT_IMAGE : BRAND_IMAGE} width={size} height={size} sizes={`${size}px`} className={className} alt="" aria-hidden="true" style={{ flexShrink: 0, objectFit: "contain" }} />
  );
}
