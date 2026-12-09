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

const MUT_CLS: Record<MutagenType, string> = {
  禄: "bg-emerald-600 text-white",
  权: "bg-red-600 text-white",
  科: "bg-blue-600 text-white",
  忌: "bg-purple-600 text-white",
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
    ? "border-[#2a303d] bg-[#151820] text-slate-100"
    : "border-[#dfd5c3] bg-[#fffdf9] text-stone-900";

  return (
    <div className="space-y-2.5">
      {/* 12 宫横向速滑条 */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {chart.palaces.map((p) => {
          const active = p.index === palace.index;
          const isRel =
            p.index === surr.opposite || p.index === surr.career || p.index === surr.wealth;
          return (
            <button
              key={p.index}
              type="button"
              onClick={() => onSelectPalace(p.index)}
              className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                active
                  ? isInk
                    ? "border-amber-400 bg-amber-400 text-slate-950 font-bold"
                    : "border-[#8b2635] bg-[#8b2635] text-white font-bold"
                  : isRel
                    ? isInk
                      ? "border-teal-400/50 bg-teal-400/10 text-teal-200"
                      : "border-teal-600/40 bg-teal-50 text-teal-900"
                    : isInk
                      ? "border-white/10 bg-white/[0.03] text-slate-300"
                      : "border-stone-200 bg-white text-stone-700"
              }`}
            >
              {p.name}
              <span className="ml-1 font-mono opacity-75">
                {p.heavenlyStem}
                {p.earthlyBranch}
              </span>
            </button>
          );
        })}
      </div>

      {/* 大字精读主卡片 */}
      <div className={`rounded-2xl border p-4 space-y-3.5 ${cardCls}`}>
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold">{palace.name}</span>
              <span className="font-mono text-sm opacity-75">
                [{palace.heavenlyStem}
                {palace.earthlyBranch}]
              </span>
              {palace.isBodyPalace && (
                <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  身宫
                </span>
              )}
              {overlayName && (
                <span className="rounded bg-sky-600/15 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 text-[11px] font-semibold">
                  {activeSlice?.label}叠{overlayName}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-xs opacity-70 font-mono">
              大限 {palace.decadal.range[0]}-{palace.decadal.range[1]}岁 · 长生:{palace.changsheng12} ·
              博士:{palace.boshi12}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="上一宫"
              onClick={() => onSelectPalace((palace.index + 11) % 12)}
              className={`rounded-xl border p-2 cursor-pointer ${
                isInk ? "border-white/15" : "border-stone-300"
              }`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="下一宫"
              onClick={() => onSelectPalace((palace.index + 1) % 12)}
              className={`rounded-xl border p-2 cursor-pointer ${
                isInk ? "border-white/15" : "border-stone-300"
              }`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 主星大字区 */}
        <div className="flex flex-wrap gap-2">
          {palace.majorStars.length > 0 ? (
            palace.majorStars.map((s) => (
              <span
                key={s.name}
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-base font-bold ${
                  isInk
                    ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
                    : "border-[#8b2635]/25 bg-[#fff8eb] text-[#8b2635]"
                }`}
              >
                {s.name}
                {s.brightness && <span className="text-xs font-normal opacity-80">{s.brightness}</span>}
                {s.mutagen && MUT_CLS[s.mutagen as MutagenType] && (
                  <span className={`rounded px-1.5 py-0.5 text-[11px] ${MUT_CLS[s.mutagen as MutagenType]}`}>
                    {s.mutagen}
                  </span>
                )}
              </span>
            ))
          ) : (
            <span className="text-sm italic opacity-65">空宫（借对宫主星）</span>
          )}
        </div>

        {/* 辅煞 + 流曜 */}
        <div className="text-xs space-y-1">
          <div>
            <span className="opacity-65">辅煞星：</span>
            {palace.minorStars.map((s) => `${s.name}${s.mutagen ? `[${s.mutagen}]` : ""}`).join("、") || "无"}
          </div>
          {palace.adjectiveStars.length > 0 && (
            <div className="opacity-80">
              <span className="opacity-70">杂曜：</span>
              {palace.adjectiveStars.map((s) => s.name).join("、")}
            </div>
          )}
          {flowStars.length > 0 && (
            <div className="text-teal-700 dark:text-cyan-300 font-medium">
              流曜：{flowStars.map((s) => s.name).join("、")}
            </div>
          )}
        </div>

        {/* 飞星四化直达 */}
        <div className="space-y-1.5 pt-2 border-t border-stone-200 dark:border-white/10">
          <div className="text-xs font-semibold">宫干（{palace.heavenlyStem}）飞星四化</div>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            {rays.map((r) => (
              <button
                key={r.mutagen}
                type="button"
                onClick={() => onSelectPalace(r.toIndex)}
                className={`flex items-center justify-between rounded-xl border px-2.5 py-2 cursor-pointer ${
                  isInk ? "border-white/10 bg-white/[0.03]" : "border-stone-200 bg-stone-50"
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${MUT_CLS[r.mutagen]}`}>
                    {r.mutagen}
                  </span>
                  <span>{r.star}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold">
                  <ArrowRight className="w-3 h-3 opacity-50" />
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
