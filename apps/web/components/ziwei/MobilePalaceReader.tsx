"use client";

import React, { useMemo } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import {
  computeFlyingRays,
  surroundedIndices,
  type AstrolabeTheme,
  type HoroscopeLayer,
  type HoroscopeSnapshot,
  type MutagenType,
  type ZiweiFullChart,
} from "@/lib/ziwei";

type Props = {
  chart: ZiweiFullChart;
  horoscope: HoroscopeSnapshot | null;
  activeLayer: HoroscopeLayer;
  selectedIndex: number;
  onSelectPalace: (index: number) => void;
  theme: AstrolabeTheme;
};

const MUT_SEAL: Record<MutagenType, { xuan: string; ink: string }> = {
  禄: { xuan: "bg-[#2D6A4F] text-[#FCF9F3]", ink: "bg-[#2D6A4F]/90 text-[#D8F3DC]" },
  权: { xuan: "bg-[#A4243B] text-[#FCF9F3]", ink: "bg-[#9E2A2B]/90 text-[#FFE5E8]" },
  科: { xuan: "bg-[#26547C] text-[#FCF9F3]", ink: "bg-[#26547C]/90 text-[#DBEAFE]" },
  忌: { xuan: "bg-[#6B3A7A] text-[#FCF9F3]", ink: "bg-[#6B3A7A]/90 text-[#F3E8FF]" },
};

export function MobilePalaceReader({
  chart,
  horoscope,
  activeLayer,
  selectedIndex,
  onSelectPalace,
  theme,
}: Props) {
  const isInk = theme === "ink";
  const palace = chart.palaces[selectedIndex] ?? chart.palaces[chart.mingPalaceIndex];
  const surr = useMemo(() => surroundedIndices(palace.index), [palace.index]);
  const rays = useMemo(
    () => computeFlyingRays(chart.palaces, palace.index, chart.schoolConfig.school),
    [chart.palaces, palace.index, chart.schoolConfig.school],
  );
  const activeSlice = horoscope && activeLayer !== "origin" ? horoscope[activeLayer] : null;
  const overlayName = activeSlice?.palaceNames[palace.index] ?? "";
  const flowStars = activeSlice?.starsByPalace[palace.index] ?? [];

  const cardCls = isInk
    ? "border-[#232938] bg-[#11141C] text-slate-100"
    : "border-[#E2D9C8] bg-[#FCF9F3] text-[#2C2520]";

  return (
    <div className="space-y-3">
      {/* 12 宫横向速滑条 */}
      <div className="zw-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        {chart.palaces.map((p) => {
          const active = p.index === palace.index;
          const isRel =
            p.index === surr.opposite || p.index === surr.career || p.index === surr.wealth;
          return (
            <button
              key={p.index}
              type="button"
              onClick={() => onSelectPalace(p.index)}
              className={`shrink-0 rounded-xl border px-3 py-1.5 font-serif-cn text-xs cursor-pointer transition ${
                active
                  ? isInk
                    ? "border-[#EBC87D] bg-[#EBC87D] text-[#0B0D12] font-bold"
                    : "border-[#9E2A2B] bg-[#9E2A2B] text-[#FCF9F3] font-bold"
                  : isRel
                    ? isInk
                      ? "border-[#52B788]/45 bg-[#52B788]/10 text-[#74C69D]"
                      : "border-[#2D6A4F]/35 bg-[#2D6A4F]/[0.07] text-[#2D6A4F]"
                    : isInk
                      ? "border-white/10 bg-[#11141C] text-slate-300"
                      : "border-[#E2D9C8] bg-[#FCF9F3] text-[#5C5349]"
              }`}
            >
              {p.name}
              <span className="ml-1 opacity-70">
                {p.heavenlyStem}
                {p.earthlyBranch}
              </span>
            </button>
          );
        })}
      </div>

      {/* 器物感大字精读卡片 */}
      <div className={`rounded-2xl border p-4 space-y-4 ${cardCls}`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-serif-cn text-xl font-bold tracking-wide">{palace.name}</span>
              <span className="font-serif-cn text-sm opacity-70">
                {palace.heavenlyStem}
                {palace.earthlyBranch}
              </span>
              {palace.isBodyPalace && (
                <span className="zw-seal bg-[#9E2A2B] text-[#FCF9F3] px-1.5 py-0.5 text-[10px]">
                  身宫
                </span>
              )}
              {overlayName && (
                <span
                  className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                    isInk
                      ? "border-[#6CA6CD]/35 bg-[#6CA6CD]/10 text-[#93C5E8]"
                      : "border-[#26547C]/30 bg-[#26547C]/[0.08] text-[#26547C]"
                  }`}
                >
                  {activeSlice?.label}叠{overlayName}
                </span>
              )}
            </div>
            <div className={`mt-1 text-xs font-mono tabular-nums ${isInk ? "text-slate-400" : "text-[#7A7064]"}`}>
              大限 {palace.decadal.range[0]}-{palace.decadal.range[1]}岁 · 长生 {palace.changsheng12} · 博士 {palace.boshi12}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="上一宫"
              onClick={() => onSelectPalace((palace.index + 11) % 12)}
              className={`rounded-xl border p-2 cursor-pointer ${
                isInk ? "border-white/10 hover:bg-white/5" : "border-[#DFD5C2] hover:bg-[#F3EDE2]"
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="下一宫"
              onClick={() => onSelectPalace((palace.index + 1) % 12)}
              className={`rounded-xl border p-2 cursor-pointer ${
                isInk ? "border-white/10 hover:bg-white/5" : "border-[#DFD5C2] hover:bg-[#F3EDE2]"
              }`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主星宋韵大字陈列 */}
        <div className="flex flex-wrap gap-2">
          {palace.majorStars.length > 0 ? (
            palace.majorStars.map((s) => (
              <span
                key={s.name}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 font-serif-cn text-lg font-bold ${
                  isInk
                    ? "border-[#EBC87D]/30 bg-[#EBC87D]/10 text-[#EBC87D]"
                    : "border-[#9E2A2B]/25 bg-[#FFF9EE] text-[#9E2A2B]"
                }`}
              >
                {s.name}
                {s.brightness && <span className="text-xs font-normal opacity-75">{s.brightness}</span>}
                {s.mutagen && MUT_SEAL[s.mutagen as MutagenType] && (
                  <span
                    className={`zw-seal px-1.5 py-0.5 text-[11px] ${
                      isInk
                        ? MUT_SEAL[s.mutagen as MutagenType].ink
                        : MUT_SEAL[s.mutagen as MutagenType].xuan
                    }`}
                  >
                    {s.mutagen}
                  </span>
                )}
              </span>
            ))
          ) : (
            <span className="font-serif-cn text-sm italic opacity-60">空宫（借对宫主星）</span>
          )}
        </div>

        {/* 辅煞 + 杂曜 + 流曜 */}
        <div className="text-xs space-y-1.5 leading-relaxed">
          <div>
            <span className="opacity-60 mr-1">辅煞：</span>
            {palace.minorStars.map((s) => `${s.name}${s.mutagen ? `[${s.mutagen}]` : ""}`).join("、") || "无"}
          </div>
          {palace.adjectiveStars.length > 0 && (
            <div className="opacity-75">
              <span className="opacity-75 mr-1">杂曜：</span>
              {palace.adjectiveStars.map((s) => s.name).join("、")}
            </div>
          )}
          {flowStars.length > 0 && (
            <div className={isInk ? "text-[#74C69D] font-medium" : "text-[#2D6A4F] font-medium"}>
              流曜：{flowStars.map((s) => s.name).join("、")}
            </div>
          )}
        </div>

        {/* 宫干飞星四化直达 */}
        <div
          className={`space-y-2 pt-3 border-t ${
            isInk ? "border-white/[0.08]" : "border-[#E6DEC9]"
          }`}
        >
          <div className="font-serif-cn text-xs font-bold">
            宫干（{palace.heavenlyStem}）飞星四化
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {rays.map((r) => (
              <button
                key={r.mutagen}
                type="button"
                onClick={() => onSelectPalace(r.toIndex)}
                className={`flex items-center justify-between rounded-xl border px-2.5 py-2 cursor-pointer transition ${
                  isInk
                    ? "border-white/[0.08] bg-[#0D1017] hover:bg-white/[0.06]"
                    : "border-[#E6DEC9] bg-[#FFFDF8] hover:bg-[#F3EDE2]"
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`zw-seal h-4 w-4 text-[10px] ${
                      isInk ? MUT_SEAL[r.mutagen].ink : MUT_SEAL[r.mutagen].xuan
                    }`}
                  >
                    {r.mutagen}
                  </span>
                  <span>{r.star}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 font-serif-cn font-bold">
                  <ArrowRight className="w-3 h-3 opacity-45" />
                  {r.toPalaceName}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
