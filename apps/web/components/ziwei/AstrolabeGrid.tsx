"use client";

import React, { useMemo } from "react";
import {
  PALACE_GRID_POS,
  SCHOOLS,
  computeFlyingRays,
  detectClassicPatterns,
  surroundedIndices,
  type AstrolabeTheme,
  type FlyingRay,
  type HoroscopeLayer,
  type HoroscopeSnapshot,
  type MutagenType,
  type PalaceDetail,
  type ZiweiFullChart,
} from "@/lib/ziwei";

type Props = {
  chart: ZiweiFullChart;
  horoscope: HoroscopeSnapshot | null;
  activeLayer: HoroscopeLayer;
  selectedIndex: number;
  onSelectPalace: (index: number) => void;
  showFlyingLines: boolean;
  showAdjectiveStars: boolean;
  theme: AstrolabeTheme;
};

const MUTAGEN_COLORS: Record<
  MutagenType,
  { stroke: string; badgeBg: string; badgeText: string; label: string }
> = {
  禄: {
    stroke: "#16a34a",
    badgeBg: "bg-emerald-600 text-white",
    badgeText: "text-emerald-700 dark:text-emerald-400",
    label: "禄",
  },
  权: {
    stroke: "#dc2626",
    badgeBg: "bg-red-600 text-white",
    badgeText: "text-red-700 dark:text-red-400",
    label: "权",
  },
  科: {
    stroke: "#2563eb",
    badgeBg: "bg-blue-600 text-white",
    badgeText: "text-blue-700 dark:text-blue-400",
    label: "科",
  },
  忌: {
    stroke: "#9333ea",
    badgeBg: "bg-purple-600 text-white",
    badgeText: "text-purple-700 dark:text-purple-400",
    label: "忌",
  },
};

const LAYER_PREFIX: Record<Exclude<HoroscopeLayer, "origin">, { short: string; chip: string }> = {
  decadal: { short: "大", chip: "bg-amber-600/15 text-amber-800 border-amber-500/30" },
  yearly: { short: "流", chip: "bg-sky-600/15 text-sky-800 border-sky-500/30" },
  monthly: { short: "月", chip: "bg-teal-600/15 text-teal-800 border-teal-500/30" },
  daily: { short: "日", chip: "bg-indigo-600/15 text-indigo-800 border-indigo-500/30" },
  hourly: { short: "时", chip: "bg-rose-600/15 text-rose-800 border-rose-500/30" },
};

const LAYER_PREFIX_INK: Record<Exclude<HoroscopeLayer, "origin">, { short: string; chip: string }> = {
  decadal: { short: "大", chip: "bg-amber-400/15 text-amber-300 border-amber-400/30" },
  yearly: { short: "流", chip: "bg-sky-400/15 text-sky-300 border-sky-400/30" },
  monthly: { short: "月", chip: "bg-teal-400/15 text-teal-300 border-teal-400/30" },
  daily: { short: "日", chip: "bg-indigo-400/15 text-indigo-300 border-indigo-400/30" },
  hourly: { short: "时", chip: "bg-rose-400/15 text-rose-300 border-rose-400/30" },
};

// 将 4×4 外圈格子的中心点投影到 0..400 SVG 坐标系的内缘，让飞星线清晰不挡文字
function innerAnchor(palaceIndex: number): { x: number; y: number } {
  const pos = PALACE_GRID_POS[palaceIndex];
  const cx = pos.col * 100 + 50;
  const cy = pos.row * 100 + 50;
  // 轻微向中宫方向收拢到宫格内缘，既一眼看出起点终点，又不遮挡宫内主星
  const dx = 200 - cx;
  const dy = 200 - cy;
  const len = Math.hypot(dx, dy) || 1;
  const pull = 36;
  return {
    x: cx + (dx / len) * pull,
    y: cy + (dy / len) * pull,
  };
}

function buildArcPath(fromIdx: number, toIdx: number, offsetIndex: number): {
  d: string;
  midX: number;
  midY: number;
} {
  const a = innerAnchor(fromIdx);
  const b = innerAnchor(toIdx);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  // 轻微朝中宫弯曲 + 多条同向线错开避免重叠
  const bend = 0.22 + offsetIndex * 0.08;
  const cx = mx + (200 - mx) * bend + (offsetIndex - 1.5) * 6;
  const cy = my + (200 - my) * bend + (offsetIndex - 1.5) * 4;
  return {
    d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
    midX: 0.25 * a.x + 0.5 * cx + 0.25 * b.x,
    midY: 0.25 * a.y + 0.5 * cy + 0.25 * b.y,
  };
}

export function AstrolabeGrid({
  chart,
  horoscope,
  activeLayer,
  selectedIndex,
  onSelectPalace,
  showFlyingLines,
  showAdjectiveStars,
  theme,
}: Props) {
  const isInk = theme === "ink";
  const surr = useMemo(() => surroundedIndices(selectedIndex), [selectedIndex]);

  const activeSlice = useMemo(() => {
    if (!horoscope || activeLayer === "origin") return null;
    return horoscope[activeLayer];
  }, [horoscope, activeLayer]);

  const flyingRays: FlyingRay[] = useMemo(
    () => computeFlyingRays(chart.palaces, selectedIndex, chart.schoolConfig.school),
    [chart.palaces, selectedIndex, chart.schoolConfig.school],
  );

  // 当前运限四化映射（星名 -> 禄/权/科/忌）
  const activeMutagenMap = useMemo(() => {
    const map = new Map<string, MutagenType>();
    if (!activeSlice) return map;
    const order: MutagenType[] = ["禄", "权", "科", "忌"];
    activeSlice.mutagen.forEach((star, i) => {
      if (star && order[i]) map.set(star, order[i]);
    });
    return map;
  }, [activeSlice]);

  // 选中的飞星落宫集合（高亮提示）
  const rayTargets = useMemo(() => {
    const map = new Map<number, FlyingRay[]>();
    for (const r of flyingRays) {
      const list = map.get(r.toIndex) ?? [];
      list.push(r);
      map.set(r.toIndex, list);
    }
    return map;
  }, [flyingRays]);

  const selectedPalace = chart.palaces[selectedIndex] ?? chart.palaces[chart.mingPalaceIndex];
  const schoolMeta = SCHOOLS[chart.schoolConfig.school] ?? SCHOOLS.default;
  const layerStyleMap = isInk ? LAYER_PREFIX_INK : LAYER_PREFIX;
  const patterns = useMemo(() => detectClassicPatterns(chart), [chart]);

  const renderPalaceCell = (p: PalaceDetail) => {
    const pos = PALACE_GRID_POS[p.index];
    const isTarget = p.index === surr.target;
    const isOpposite = p.index === surr.opposite;
    const isTrine = p.index === surr.career || p.index === surr.wealth;
    const isSurrounded = isTarget || isOpposite || isTrine;
    const incomingRays = rayTargets.get(p.index) ?? [];
    const overlayName = activeSlice?.palaceNames[p.index] ?? "";
    const flowStars = activeSlice?.starsByPalace[p.index] ?? [];
    const isDecadalNow = horoscope ? horoscope.decadal.index === p.index : false;
    const isYearlyNow = horoscope ? horoscope.yearly.index === p.index : false;

    const baseBg = isInk
      ? isTarget
        ? "bg-[#1f2633] ring-2 ring-amber-400/80 z-10"
        : isOpposite
          ? "bg-[#1c212c] ring-1 ring-rose-400/50"
          : isTrine
            ? "bg-[#191f29] ring-1 ring-teal-400/40"
            : "bg-[#151820] hover:bg-[#1a1f29]"
      : isTarget
        ? "bg-[#fff8eb] ring-2 ring-[#b45309] z-10 shadow-sm"
        : isOpposite
          ? "bg-[#fff5f5] ring-1 ring-[#dc2626]/40"
          : isTrine
            ? "bg-[#f2faf8] ring-1 ring-[#147d83]/40"
            : "bg-[#fffdf9] hover:bg-[#faf6ee]";

    const borderClass = isInk ? "border-[#2a303d]" : "border-[#dfd5c3]";

    return (
      <button
        key={p.index}
        type="button"
        onClick={() => onSelectPalace(p.index)}
        style={{ gridRow: pos.row + 1, gridColumn: pos.col + 1 }}
        aria-pressed={isTarget}
        data-palace-index={p.index}
        data-palace-name={p.name}
        className={`relative flex flex-col justify-between text-left border ${borderClass} ${baseBg} p-1.5 sm:p-2.5 transition-all duration-150 min-h-[118px] sm:min-h-[146px] lg:min-h-[162px] overflow-hidden cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-amber-500`}
      >
        {/* 顶部角色标记（三方四正 / 飞星入宫） */}
        <div className="flex items-start justify-between gap-1 min-w-0">
          {/* 主星列 */}
          <div className="flex flex-wrap gap-x-1.5 gap-y-0.5 leading-tight min-w-0">
            {p.majorStars.length > 0 ? (
              p.majorStars.map((s) => {
                const originMut = s.mutagen as MutagenType | "";
                const activeMut = activeMutagenMap.get(s.name);
                return (
                  <span key={s.name} className="inline-flex items-center gap-0.5">
                    <span
                      className={`text-[12px] sm:text-[14px] font-bold tracking-tight ${
                        isInk ? "text-[#f3c677]" : "text-[#8b2635]"
                      }`}
                    >
                      {s.name}
                    </span>
                    {s.brightness && (
                      <span
                        className={`text-[9px] sm:text-[10px] ${
                          s.brightness === "庙" || s.brightness === "旺"
                            ? isInk
                              ? "text-amber-300/90"
                              : "text-amber-700"
                            : isInk
                              ? "text-slate-400"
                              : "text-stone-400"
                        }`}
                      >
                        {s.brightness}
                      </span>
                    )}
                    {originMut && MUTAGEN_COLORS[originMut] && (
                      <span
                        title={`生年化${originMut}`}
                        className={`inline-flex items-center justify-center rounded px-1 text-[9px] sm:text-[10px] font-bold leading-[14px] ${MUTAGEN_COLORS[originMut].badgeBg}`}
                      >
                        {originMut}
                      </span>
                    )}
                    {activeMut && activeLayer !== "origin" && (
                      <span
                        title={`${activeSlice?.label}化${activeMut}`}
                        className={`inline-flex items-center justify-center rounded border px-0.5 text-[9px] font-semibold leading-[13px] ${layerStyleMap[activeLayer].chip}`}
                      >
                        {layerStyleMap[activeLayer].short}
                        {activeMut}
                      </span>
                    )}
                  </span>
                );
              })
            ) : (
              <span className={`text-[10px] italic ${isInk ? "text-slate-500" : "text-stone-400"}`}>
                空宫(借对宫)
              </span>
            )}
          </div>

          {/* 右上角：本宫角色 / 自化微标 */}
          <div className="flex flex-col items-end gap-0.5 shrink-0">
            {isTarget && (
              <span
                className={`rounded px-1 text-[9px] font-semibold ${
                  isInk ? "bg-amber-400/20 text-amber-300" : "bg-amber-600/15 text-amber-800"
                }`}
              >
                本宫
              </span>
            )}
            {isOpposite && (
              <span
                className={`rounded px-1 text-[9px] font-semibold ${
                  isInk ? "bg-rose-400/20 text-rose-300" : "bg-rose-600/15 text-rose-700"
                }`}
              >
                对宫
              </span>
            )}
            {isTrine && (
              <span
                className={`rounded px-1 text-[9px] font-semibold ${
                  isInk ? "bg-teal-400/20 text-teal-300" : "bg-teal-600/15 text-teal-800"
                }`}
              >
                三合
              </span>
            )}
            {p.outwardSelfMutagens.map((m) => (
              <span
                key={`out-${m.mutagen}`}
                title={`离心自化${m.mutagen}(${m.star})`}
                className={`text-[9px] font-mono font-semibold leading-none ${MUTAGEN_COLORS[m.mutagen].badgeText}`}
              >
                ↗{m.mutagen}
              </span>
            ))}
            {p.inwardSelfMutagens.map((m) => (
              <span
                key={`in-${m.mutagen}`}
                title={`向心自化${m.mutagen}(${m.star}射对宫)`}
                className={`text-[9px] font-mono leading-none opacity-80 ${MUTAGEN_COLORS[m.mutagen].badgeText}`}
              >
                ↙{m.mutagen}
              </span>
            ))}
          </div>
        </div>

        {/* 中段：辅煞 + 杂曜 + 流曜 */}
        <div className="my-1 space-y-0.5 min-w-0">
          {p.minorStars.length > 0 && (
            <div className="flex flex-wrap gap-x-1 gap-y-0.5 leading-tight">
              {p.minorStars.map((s) => {
                const originMut = s.mutagen as MutagenType | "";
                const activeMut = activeMutagenMap.get(s.name);
                const isTough = ["擎羊", "陀罗", "火星", "铃星", "地空", "地劫"].includes(s.name);
                return (
                  <span
                    key={s.name}
                    className={`inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] ${
                      isTough
                        ? isInk
                          ? "text-rose-300/90"
                          : "text-rose-700/90"
                        : isInk
                          ? "text-sky-300/90"
                          : "text-slate-700"
                    }`}
                  >
                    {s.name}
                    {originMut && MUTAGEN_COLORS[originMut] && (
                      <span
                        className={`rounded px-0.5 text-[8px] font-bold leading-[12px] ${MUTAGEN_COLORS[originMut].badgeBg}`}
                      >
                        {originMut}
                      </span>
                    )}
                    {activeMut && activeLayer !== "origin" && (
                      <span
                        className={`rounded border px-0.5 text-[8px] leading-[11px] ${layerStyleMap[activeLayer].chip}`}
                      >
                        {layerStyleMap[activeLayer].short}
                        {activeMut}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {showAdjectiveStars && p.adjectiveStars.length > 0 && (
            <div
              className={`hidden sm:flex flex-wrap gap-x-1 text-[9.5px] leading-tight ${
                isInk ? "text-slate-400/80" : "text-stone-500"
              }`}
            >
              {p.adjectiveStars.slice(0, 6).map((s) => (
                <span key={s.name}>{s.name}</span>
              ))}
            </div>
          )}

          {flowStars.length > 0 && activeLayer !== "origin" && (
            <div className="flex flex-wrap gap-x-1 text-[9.5px] leading-tight">
              {flowStars.map((s) => (
                <span
                  key={s.name}
                  className={isInk ? "text-cyan-300/90" : "text-teal-700 font-medium"}
                >
                  {s.name}
                </span>
              ))}
            </div>
          )}

          {/* 飞星落入提示徽标 */}
          {showFlyingLines && incomingRays.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {incomingRays.map((r) => (
                <span
                  key={`ray-${r.mutagen}`}
                  className={`inline-flex items-center rounded px-1 py-0 text-[9px] font-semibold leading-[14px] ${MUTAGEN_COLORS[r.mutagen].badgeBg}`}
                >
                  飞{r.mutagen}·{r.star}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 底部栏：大限年龄 + 叠宫 + 本命宫名 + 干支 */}
        <div
          className={`flex items-end justify-between gap-1 pt-1 border-t ${
            isInk ? "border-white/10" : "border-stone-200/80"
          }`}
        >
          <div className="flex flex-col leading-none gap-0.5 min-w-0">
            <span
              className={`text-[9px] sm:text-[10px] font-mono ${
                isDecadalNow
                  ? isInk
                    ? "text-amber-300 font-bold"
                    : "text-amber-700 font-bold"
                  : isInk
                    ? "text-slate-400"
                    : "text-stone-500"
              }`}
            >
              {p.decadal.range[0]}-{p.decadal.range[1]}
            </span>
            <span className={`hidden sm:inline text-[9px] ${isInk ? "text-slate-500" : "text-stone-400"}`}>
              {p.changsheng12}·{p.boshi12}
            </span>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 flex-wrap justify-center">
            {overlayName && activeLayer !== "origin" && (
              <span
                className={`rounded border px-1 text-[9px] sm:text-[10px] font-semibold leading-[15px] ${layerStyleMap[activeLayer].chip}`}
              >
                {layerStyleMap[activeLayer].short}
                {overlayName.replace(/宫$/, "")}
              </span>
            )}
            <span
              className={`text-[11px] sm:text-[12px] font-bold ${
                isSurrounded
                  ? isInk
                    ? "text-white"
                    : "text-stone-900"
                  : isInk
                    ? "text-slate-200"
                    : "text-stone-800"
              }`}
            >
              {p.name}
            </span>
            {p.isBodyPalace && (
              <span className="rounded bg-rose-600/90 px-1 text-[8.5px] font-bold text-white leading-[14px]">
                身
              </span>
            )}
            {p.isOriginalPalace && (
              <span className="hidden sm:inline rounded bg-amber-600/90 px-1 text-[8.5px] font-bold text-white leading-[14px]">
                来因
              </span>
            )}
          </div>

          <div className="flex flex-col items-end leading-none gap-0.5 shrink-0">
            <span
              className={`text-[10px] sm:text-[11px] font-mono font-semibold ${
                isYearlyNow
                  ? isInk
                    ? "text-sky-300"
                    : "text-sky-700"
                  : isInk
                    ? "text-slate-300"
                    : "text-stone-600"
              }`}
            >
              {p.heavenlyStem}
              {p.earthlyBranch}
            </span>
          </div>
        </div>
      </button>
    );
  };

  // 三方四正坐标
  const pTarget = innerAnchor(surr.target);
  const pOpp = innerAnchor(surr.opposite);
  const pCareer = innerAnchor(surr.career);
  const pWealth = innerAnchor(surr.wealth);

  return (
    <div
      className={`relative w-full rounded-2xl border shadow-sm overflow-hidden ${
        isInk ? "border-[#2a303d] bg-[#11141a]" : "border-[#dfd5c3] bg-[#f4efe4]"
      }`}
    >
      {/* 4×4 传统命盘网格 */}
      <div className="relative grid grid-cols-4 grid-rows-4">
        {chart.palaces.map(renderPalaceCell)}

        {/* 中宫 2×2 信息枢纽 */}
        <div
          style={{ gridRow: "2 / span 2", gridColumn: "2 / span 2" }}
          className={`relative flex flex-col justify-between p-2.5 sm:p-4 lg:p-5 border ${
            isInk
              ? "border-[#2a303d] bg-[#12161e]/95 text-slate-100"
              : "border-[#dfd5c3] bg-[#fbf8f1]/95 text-stone-800"
          }`}
        >
          {/* 顶行：命主名 + 五行局 + 流派 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-sm sm:text-base font-semibold truncate">
                  {chart.input.name || "未命名命盘"}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    isInk ? "bg-amber-400/15 text-amber-300" : "bg-[#8b2635]/10 text-[#8b2635]"
                  }`}
                >
                  {chart.gender} · {chart.fiveElements}
                </span>
              </div>
              <span
                className={`text-[10px] rounded border px-1.5 py-0.5 ${
                  isInk ? "border-white/10 text-slate-400" : "border-stone-300 text-stone-500"
                }`}
              >
                {schoolMeta.shortName}
              </span>
            </div>

            {/* 公历 / 农历 / 八字 */}
            <div className={`text-[10px] sm:text-xs space-y-0.5 ${isInk ? "text-slate-300" : "text-stone-600"}`}>
              <div className="flex flex-wrap gap-x-2">
                <span>公历 {chart.solarDate}</span>
                <span>{chart.shichen}</span>
                {chart.trueSolar && (
                  <span className={isInk ? "text-emerald-400" : "text-emerald-700"}>
                    真太阳时 {chart.trueSolar.formattedTime} ({chart.trueSolar.totalOffsetMin >= 0 ? "+" : ""}
                    {chart.trueSolar.totalOffsetMin}分)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-2">
                <span>农历 {chart.lunarDate}</span>
                <span className="hidden sm:inline">属{chart.zodiac} · {chart.sign}</span>
              </div>
              <div className="font-mono text-[10.5px] sm:text-xs tracking-wider pt-0.5">
                四柱：<strong className={isInk ? "text-amber-200" : "text-stone-900"}>{chart.bazi}</strong>
              </div>
              <div className="flex flex-wrap gap-x-3 text-[10px] sm:text-[11px]">
                <span>命主：<strong>{chart.soul}</strong></span>
                <span>身主：<strong>{chart.body}</strong></span>
                {horoscope && (
                  <span>虚岁：<strong>{horoscope.nominalAge}岁</strong></span>
                )}
              </div>
              {patterns.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {patterns.slice(0, 4).map((pt) => (
                    <span
                      key={pt.id}
                      title={`${pt.basis}：${pt.summary}`}
                      className={`rounded-md px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-semibold ${
                        pt.tone === "auspicious"
                          ? isInk
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : pt.tone === "dynamic"
                            ? isInk
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                            : isInk
                              ? "bg-purple-500/15 text-purple-300"
                              : "bg-purple-50 text-purple-800 border border-purple-200"
                      }`}
                    >
                      {pt.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 中下：当前选中宫位 + 宫干飞星四化实时速览 */}
          <div
            className={`mt-2 rounded-xl border p-2 sm:p-2.5 space-y-1.5 ${
              isInk ? "border-white/10 bg-white/[0.03]" : "border-[#e6dcc9] bg-white/80"
            }`}
          >
            <div className="flex items-center justify-between gap-1 text-[10.5px] sm:text-xs">
              <span className="font-semibold">
                焦点：{selectedPalace.name}[{selectedPalace.heavenlyStem}
                {selectedPalace.earthlyBranch}]
                {activeSlice ? ` · ${activeSlice.label}叠${activeSlice.palaceNames[selectedPalace.index]}` : ""}
              </span>
              <span className={`text-[10px] ${isInk ? "text-slate-400" : "text-stone-500"}`}>
                三方：{chart.palaces[surr.opposite]?.name} / {chart.palaces[surr.career]?.name} /{" "}
                {chart.palaces[surr.wealth]?.name}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 text-[10px] sm:text-[11px]">
              {flyingRays.map((r) => (
                <button
                  key={r.mutagen}
                  type="button"
                  onClick={() => onSelectPalace(r.toIndex)}
                  className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 text-left transition cursor-pointer ${
                    isInk ? "hover:bg-white/10" : "hover:bg-stone-100"
                  }`}
                >
                  <span
                    className={`inline-flex w-4 h-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold ${MUTAGEN_COLORS[r.mutagen].badgeBg}`}
                  >
                    {r.mutagen}
                  </span>
                  <span className="truncate">
                    {r.star} → <strong>{r.toPalaceName}</strong>
                    {r.isOutwardSelf ? " ↗自化" : r.isInwardOpposite ? " ↙冲" : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SVG 矢量叠加层：三方四正辅助线 + 宫干飞星四化弧线 */}
        <svg
          viewBox="0 0 400 400"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full z-20"
          aria-hidden="true"
        >
          <defs>
            {(["禄", "权", "科", "忌"] as MutagenType[]).map((m) => (
              <marker
                key={m}
                id={`arrow-${m}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={MUTAGEN_COLORS[m].stroke} />
              </marker>
            ))}
          </defs>

          {/* 三方四正虚线框 */}
          <polygon
            points={`${pTarget.x},${pTarget.y} ${pCareer.x},${pCareer.y} ${pWealth.x},${pWealth.y}`}
            fill={isInk ? "rgba(251, 191, 36, 0.04)" : "rgba(20, 125, 131, 0.05)"}
            stroke={isInk ? "rgba(94, 234, 212, 0.32)" : "rgba(20, 125, 131, 0.35)"}
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <line
            x1={pTarget.x}
            y1={pTarget.y}
            x2={pOpp.x}
            y2={pOpp.y}
            stroke={isInk ? "rgba(251, 113, 133, 0.38)" : "rgba(220, 38, 38, 0.32)"}
            strokeWidth="1.3"
            strokeDasharray="3 3"
          />

          {/* 飞星四化彩色弧线 */}
          {showFlyingLines &&
            flyingRays
              .filter((r) => !r.isOutwardSelf)
              .map((r, idx) => {
                const { d, midX, midY } = buildArcPath(r.fromIndex, r.toIndex, idx);
                const color = MUTAGEN_COLORS[r.mutagen].stroke;
                return (
                  <g key={`${r.fromIndex}-${r.toIndex}-${r.mutagen}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth="1.8"
                      strokeOpacity={isInk ? 0.78 : 0.72}
                      markerEnd={`url(#arrow-${r.mutagen})`}
                    />
                    <circle cx={midX} cy={midY} r="7.5" fill={color} fillOpacity="0.92" />
                    <text
                      x={midX}
                      y={midY + 3}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      {r.mutagen}
                    </text>
                  </g>
                );
              })}
        </svg>
      </div>

      {/* 底部极简图例与快捷键提示栏 */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[10.5px] ${
          isInk
            ? "border-[#2a303d] bg-[#12161e] text-slate-400"
            : "border-[#dfd5c3] bg-[#faf5eb] text-stone-500"
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-600" />
            化禄
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
            化权
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-blue-600" />
            化科
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-purple-600" />
            化忌
          </span>
          <span className="font-mono">↗离心自化</span>
          <span className="font-mono">↙向心冲对宫</span>
        </div>
        <div className="hidden md:flex items-center gap-2 font-mono opacity-80">
          <span>←/→ 切宫</span>
          <span>1-6 运限</span>
          <span>F 飞星线</span>
          <span>T 主题</span>
        </div>
      </div>
    </div>
  );
}
