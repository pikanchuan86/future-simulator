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

// 低饱和东方矿物色系：松石绿(禄) · 朱砂绛(权) · 靛青蓝(科) · 绛紫(忌)
const MUTAGEN_PALETTE: Record<
  MutagenType,
  { strokeXuan: string; strokeInk: string; sealXuan: string; sealInk: string; textXuan: string; textInk: string }
> = {
  禄: {
    strokeXuan: "#2D6A4F",
    strokeInk: "#52B788",
    sealXuan: "bg-[#2D6A4F] text-[#FCF9F3]",
    sealInk: "bg-[#2D6A4F]/90 text-[#D8F3DC] ring-1 ring-[#52B788]/50",
    textXuan: "text-[#2D6A4F]",
    textInk: "text-[#52B788]",
  },
  权: {
    strokeXuan: "#A4243B",
    strokeInk: "#E06D7E",
    sealXuan: "bg-[#A4243B] text-[#FCF9F3]",
    sealInk: "bg-[#9E2A2B]/90 text-[#FFE5E8] ring-1 ring-[#E06D7E]/50",
    textXuan: "text-[#A4243B]",
    textInk: "text-[#E06D7E]",
  },
  科: {
    strokeXuan: "#26547C",
    strokeInk: "#6CA6CD",
    sealXuan: "bg-[#26547C] text-[#FCF9F3]",
    sealInk: "bg-[#26547C]/90 text-[#DBEAFE] ring-1 ring-[#6CA6CD]/50",
    textXuan: "text-[#26547C]",
    textInk: "text-[#6CA6CD]",
  },
  忌: {
    strokeXuan: "#6B3A7A",
    strokeInk: "#C084D8",
    sealXuan: "bg-[#6B3A7A] text-[#FCF9F3]",
    sealInk: "bg-[#6B3A7A]/90 text-[#F3E8FF] ring-1 ring-[#C084D8]/50",
    textXuan: "text-[#6B3A7A]",
    textInk: "text-[#C084D8]",
  },
};

const LAYER_META: Record<
  Exclude<HoroscopeLayer, "origin">,
  { short: string; xuan: string; ink: string }
> = {
  decadal: {
    short: "大",
    xuan: "border-[#B68D40]/40 bg-[#B68D40]/12 text-[#7C5B1B]",
    ink: "border-[#D4A853]/35 bg-[#D4A853]/12 text-[#E8C57B]",
  },
  yearly: {
    short: "流",
    xuan: "border-[#26547C]/35 bg-[#26547C]/10 text-[#1F4668]",
    ink: "border-[#6CA6CD]/35 bg-[#6CA6CD]/12 text-[#93C5E8]",
  },
  monthly: {
    short: "月",
    xuan: "border-[#2D6A4F]/35 bg-[#2D6A4F]/10 text-[#23533D]",
    ink: "border-[#52B788]/35 bg-[#52B788]/12 text-[#74C69D]",
  },
  daily: {
    short: "日",
    xuan: "border-[#6B3A7A]/35 bg-[#6B3A7A]/10 text-[#592E66]",
    ink: "border-[#C084D8]/35 bg-[#C084D8]/12 text-[#D8B4E8]",
  },
  hourly: {
    short: "时",
    xuan: "border-[#A4243B]/35 bg-[#A4243B]/10 text-[#8B1E32]",
    ink: "border-[#E06D7E]/35 bg-[#E06D7E]/12 text-[#F29AA7]",
  },
};

// 精准锚定在 12 宫紧贴中宫 2×2 的内缘点，所有三方四正与飞星弧线优雅滑过中宫边界，绝不遮挡宫内星曜！
function courtEdgeAnchor(palaceIndex: number): { x: number; y: number } {
  const { row, col } = PALACE_GRID_POS[palaceIndex];
  if (row === 0 && col === 0) return { x: 100, y: 100 }; // 巳
  if (row === 0 && col === 3) return { x: 300, y: 100 }; // 申
  if (row === 3 && col === 0) return { x: 100, y: 300 }; // 寅
  if (row === 3 && col === 3) return { x: 300, y: 300 }; // 亥
  if (row === 0) return { x: col * 100 + 50, y: 100 }; // 午 未
  if (row === 3) return { x: col * 100 + 50, y: 300 }; // 丑 子
  if (col === 0) return { x: 100, y: row * 100 + 50 }; // 辰 卯
  return { x: 300, y: row * 100 + 50 }; // 酉 戌
}

function buildSilkArc(fromIdx: number, toIdx: number, offsetIndex: number) {
  const a = courtEdgeAnchor(fromIdx);
  const b = courtEdgeAnchor(toIdx);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  // 温和向中宫圆心 (200, 200) 弯曲，多条飞星自然错层不打架
  const pull = 0.24 + offsetIndex * 0.06;
  const cx = mx + (200 - mx) * pull + (offsetIndex - 1.5) * 4;
  const cy = my + (200 - my) * pull + (offsetIndex - 1.5) * 3;
  // 把印章标签放在靠近起点 32% 处（避开中宫正中央八字文本）
  const t = 0.34;
  const labelX = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
  const labelY = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
  return {
    d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
    labelX,
    labelY,
  };
}

const TOUGH_STARS = new Set(["擎羊", "陀罗", "火星", "铃星", "地空", "地劫"]);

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

  const activeSlice = useMemo(
    () => (horoscope && activeLayer !== "origin" ? horoscope[activeLayer] : null),
    [horoscope, activeLayer],
  );

  const flyingRays: FlyingRay[] = useMemo(
    () => computeFlyingRays(chart.palaces, selectedIndex, chart.schoolConfig.school),
    [chart.palaces, selectedIndex, chart.schoolConfig.school],
  );

  const activeMutagenMap = useMemo(() => {
    const map = new Map<string, MutagenType>();
    if (!activeSlice) return map;
    const order: MutagenType[] = ["禄", "权", "科", "忌"];
    activeSlice.mutagen.forEach((star, i) => {
      if (star && order[i]) map.set(star, order[i]);
    });
    return map;
  }, [activeSlice]);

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
  const patterns = useMemo(() => detectClassicPatterns(chart), [chart]);
  const baziPillars = useMemo(() => chart.bazi.split(/\s+/).filter(Boolean).slice(0, 4), [chart.bazi]);

  const renderPalaceCell = (p: PalaceDetail) => {
    const pos = PALACE_GRID_POS[p.index];
    const isTarget = p.index === surr.target;
    const isOpposite = p.index === surr.opposite;
    const isTrine = p.index === surr.career || p.index === surr.wealth;
    const incomingRays = rayTargets.get(p.index) ?? [];
    const overlayName = activeSlice?.palaceNames[p.index] ?? "";
    const flowStars = activeSlice?.starsByPalace[p.index] ?? [];
    const isDecadalNow = horoscope ? horoscope.decadal.index === p.index : false;

    const surfaceCls = isInk
      ? isTarget
        ? "bg-[#1A202C] shadow-[inset_0_0_0_1.5px_rgba(232,197,123,0.85)] z-10"
        : isOpposite
          ? "bg-[#161A24] shadow-[inset_0_0_0_1px_rgba(224,109,126,0.42)]"
          : isTrine
            ? "bg-[#141A23] shadow-[inset_0_0_0_1px_rgba(82,183,136,0.34)]"
            : "bg-[#11141C] hover:bg-[#161B25]"
      : isTarget
        ? "bg-[#FFF9EE] shadow-[inset_0_0_0_1.5px_#9E2A2B] z-10"
        : isOpposite
          ? "bg-[#FDF6F5] shadow-[inset_0_0_0_1px_rgba(164,36,59,0.32)]"
          : isTrine
            ? "bg-[#F4F9F6] shadow-[inset_0_0_0_1px_rgba(45,106,79,0.32)]"
            : "bg-[#FCF9F3] hover:bg-[#F8F3E8]";

    const cellBorder = isInk ? "border-[#232938]" : "border-[#E2D9C8]";

    return (
      <button
        key={p.index}
        type="button"
        onClick={() => onSelectPalace(p.index)}
        style={{ gridRow: pos.row + 1, gridColumn: pos.col + 1 }}
        aria-pressed={isTarget}
        data-palace-index={p.index}
        data-palace-name={p.name}
        className={`group relative flex flex-col justify-between text-left border ${cellBorder} ${surfaceCls} p-1.5 sm:p-2.5 transition-colors duration-150 min-h-[128px] sm:min-h-[164px] lg:min-h-[178px] overflow-hidden cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-amber-500`}
      >
        {/* 顶区：经典竖排星曜（左主星朱砂/鎏金大字 + 右辅煞分列）+ 右上角色印签 */}
        <div className="flex items-start justify-between gap-1 min-w-0">
          <div className="flex items-start gap-1 sm:gap-1.5 min-w-0 overflow-hidden">
            {/* 主星竖排 */}
            {p.majorStars.length > 0 ? (
              p.majorStars.map((s) => {
                const originMut = s.mutagen as MutagenType | "";
                const activeMut = activeMutagenMap.get(s.name);
                return (
                  <div key={s.name} className="flex flex-col items-center shrink-0">
                    <span
                      className={`zw-vtext font-serif-cn text-[12.5px] sm:text-[15px] font-bold leading-none ${
                        isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"
                      }`}
                    >
                      {s.name}
                    </span>
                    {s.brightness && (
                      <span
                        className={`mt-0.5 text-[9px] sm:text-[10px] leading-none font-serif-cn ${
                          s.brightness === "庙" || s.brightness === "旺"
                            ? isInk
                              ? "text-[#D4A853]"
                              : "text-[#9A6B26]"
                            : isInk
                              ? "text-slate-500"
                              : "text-stone-400"
                        }`}
                      >
                        {s.brightness}
                      </span>
                    )}
                    {originMut && MUTAGEN_PALETTE[originMut] && (
                      <span
                        title={`生年化${originMut}`}
                        className={`zw-seal mt-0.5 h-[14px] w-[14px] sm:h-[16px] sm:w-[16px] text-[9.5px] sm:text-[10.5px] ${
                          isInk ? MUTAGEN_PALETTE[originMut].sealInk : MUTAGEN_PALETTE[originMut].sealXuan
                        }`}
                      >
                        {originMut}
                      </span>
                    )}
                    {activeMut && activeLayer !== "origin" && (
                      <span
                        title={`${activeSlice?.label}化${activeMut}`}
                        className={`mt-0.5 rounded border px-0.5 text-[8px] sm:text-[9px] font-semibold leading-[12px] ${
                          isInk ? LAYER_META[activeLayer].ink : LAYER_META[activeLayer].xuan
                        }`}
                      >
                        {LAYER_META[activeLayer].short}
                        {activeMut}
                      </span>
                    )}
                  </div>
                );
              })
            ) : (
              <span
                className={`zw-vtext font-serif-cn text-[10.5px] sm:text-[11.5px] opacity-45 pt-0.5 ${
                  isInk ? "text-slate-400" : "text-stone-500"
                }`}
              >
                空宫
              </span>
            )}

            {/* 辅煞星竖排紧凑列 */}
            {p.minorStars.length > 0 && (
              <div className="flex items-start gap-0.5 sm:gap-1 pl-0.5 border-l border-stone-300/40 dark:border-white/10">
                {p.minorStars.slice(0, 5).map((s) => {
                  const originMut = s.mutagen as MutagenType | "";
                  const activeMut = activeMutagenMap.get(s.name);
                  const isTough = TOUGH_STARS.has(s.name);
                  return (
                    <div key={s.name} className="flex flex-col items-center shrink-0">
                      <span
                        className={`zw-vtext text-[9.5px] sm:text-[11px] leading-none ${
                          isTough
                            ? isInk
                              ? "text-[#DF8080]"
                              : "text-[#9B3434]"
                            : isInk
                              ? "text-[#8EB3D8]"
                              : "text-[#2C5282]"
                        }`}
                      >
                        {s.name}
                      </span>
                      {originMut && MUTAGEN_PALETTE[originMut] && (
                        <span
                          className={`zw-seal mt-0.5 h-[12px] w-[12px] text-[8px] ${
                            isInk ? MUTAGEN_PALETTE[originMut].sealInk : MUTAGEN_PALETTE[originMut].sealXuan
                          }`}
                        >
                          {originMut}
                        </span>
                      )}
                      {activeMut && activeLayer !== "origin" && (
                        <span
                          className={`mt-0.5 rounded border px-0.5 text-[7.5px] leading-[10px] ${
                            isInk ? LAYER_META[activeLayer].ink : LAYER_META[activeLayer].xuan
                          }`}
                        >
                          {activeMut}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 右上角：角色微签 + 自化方向符号 */}
          <div className="flex flex-col items-end gap-0.5 shrink-0">
            {isTarget && (
              <span
                className={`rounded-sm px-1 py-0.5 text-[8.5px] font-semibold leading-none ${
                  isInk ? "bg-[#EBC87D]/20 text-[#EBC87D]" : "bg-[#9E2A2B]/12 text-[#9E2A2B]"
                }`}
              >
                本
              </span>
            )}
            {isOpposite && (
              <span
                className={`rounded-sm px-1 py-0.5 text-[8.5px] font-semibold leading-none ${
                  isInk ? "bg-[#E06D7E]/15 text-[#E06D7E]" : "bg-[#A4243B]/10 text-[#A4243B]"
                }`}
              >
                对
              </span>
            )}
            {isTrine && (
              <span
                className={`rounded-sm px-1 py-0.5 text-[8.5px] font-semibold leading-none ${
                  isInk ? "bg-[#52B788]/15 text-[#52B788]" : "bg-[#2D6A4F]/10 text-[#2D6A4F]"
                }`}
              >
                合
              </span>
            )}
            {p.outwardSelfMutagens.map((m) => (
              <span
                key={`out-${m.mutagen}`}
                title={`离心自化${m.mutagen}(${m.star})`}
                className={`font-mono text-[9px] font-bold leading-none ${
                  isInk ? MUTAGEN_PALETTE[m.mutagen].textInk : MUTAGEN_PALETTE[m.mutagen].textXuan
                }`}
              >
                ↗{m.mutagen}
              </span>
            ))}
            {p.inwardSelfMutagens.map((m) => (
              <span
                key={`in-${m.mutagen}`}
                title={`向心自化${m.mutagen}(${m.star}冲对宫)`}
                className={`font-mono text-[9px] leading-none opacity-75 ${
                  isInk ? MUTAGEN_PALETTE[m.mutagen].textInk : MUTAGEN_PALETTE[m.mutagen].textXuan
                }`}
              >
                ↙{m.mutagen}
              </span>
            ))}
          </div>
        </div>

        {/* 中下辅区：杂曜 + 流曜 + 飞星落入精致小印 */}
        <div className="my-1 space-y-0.5 min-w-0">
          {showAdjectiveStars && p.adjectiveStars.length > 0 && (
            <div
              className={`hidden sm:flex flex-wrap gap-x-1.5 text-[9.5px] leading-tight ${
                isInk ? "text-slate-500" : "text-[#8C8275]"
              }`}
            >
              {p.adjectiveStars.slice(0, 5).map((s) => (
                <span key={s.name}>{s.name}</span>
              ))}
            </div>
          )}

          {flowStars.length > 0 && activeLayer !== "origin" && (
            <div className="flex flex-wrap gap-x-1 text-[9.5px] leading-tight">
              {flowStars.slice(0, 4).map((s) => (
                <span
                  key={s.name}
                  className={isInk ? "text-[#74C69D]" : "text-[#2D6A4F] font-medium"}
                >
                  {s.name}
                </span>
              ))}
            </div>
          )}

          {showFlyingLines && incomingRays.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {incomingRays.map((r) => (
                <span
                  key={`ray-${r.mutagen}`}
                  className={`zw-seal px-1 py-0.5 text-[8.5px] sm:text-[9.5px] ${
                    isInk ? MUTAGEN_PALETTE[r.mutagen].sealInk : MUTAGEN_PALETTE[r.mutagen].sealXuan
                  }`}
                >
                  飞{r.mutagen}·{r.star}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* 底栏：大限岁数 / 叠宫 + 宋体宫名印签 / 干支 */}
        <div
          className={`flex items-end justify-between gap-1 pt-1.5 border-t ${
            isInk ? "border-white/[0.08]" : "border-[#E6DEC9]"
          }`}
        >
          <div className="flex flex-col leading-none gap-0.5 min-w-0">
            <span
              className={`font-mono tabular-nums text-[9px] sm:text-[10px] ${
                isDecadalNow
                  ? isInk
                    ? "text-[#EBC87D] font-bold"
                    : "text-[#9E2A2B] font-bold"
                  : isInk
                    ? "text-slate-500"
                    : "text-[#8C8275]"
              }`}
            >
              {p.decadal.range[0]}-{p.decadal.range[1]}
            </span>
            <span className={`hidden sm:inline text-[8.5px] ${isInk ? "text-slate-600" : "text-[#A69C8E]"}`}>
              {p.changsheng12}·{p.boshi12}
            </span>
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1 justify-center flex-wrap">
            {overlayName && activeLayer !== "origin" && (
              <span
                className={`rounded border px-1 text-[8.5px] sm:text-[9.5px] font-semibold leading-[14px] ${
                  isInk ? LAYER_META[activeLayer].ink : LAYER_META[activeLayer].xuan
                }`}
              >
                {LAYER_META[activeLayer].short}
                {overlayName.replace(/宫$/, "")}
              </span>
            )}
            <span
              className={`font-serif-cn text-[11.5px] sm:text-[13px] font-bold tracking-wide ${
                isTarget
                  ? isInk
                    ? "text-[#EBC87D]"
                    : "text-[#9E2A2B]"
                  : isInk
                    ? "text-slate-200"
                    : "text-[#2C2520]"
              }`}
            >
              {p.name}
            </span>
            {p.isBodyPalace && (
              <span
                className={`zw-seal px-1 py-0.5 text-[8px] ${
                  isInk ? "bg-[#9E2A2B]/80 text-[#FFE5E8]" : "bg-[#9E2A2B] text-[#FCF9F3]"
                }`}
              >
                身
              </span>
            )}
            {p.isOriginalPalace && (
              <span
                className={`hidden sm:inline-flex zw-seal px-1 py-0.5 text-[8px] ${
                  isInk ? "bg-[#B68D40]/30 text-[#EBC87D]" : "bg-[#B68D40]/20 text-[#7C5B1B]"
                }`}
              >
                来因
              </span>
            )}
          </div>

          <span
            className={`font-serif-cn text-[10.5px] sm:text-[12px] font-semibold shrink-0 ${
              isInk ? "text-slate-400" : "text-[#5C5349]"
            }`}
          >
            {p.heavenlyStem}
            {p.earthlyBranch}
          </span>
        </div>
      </button>
    );
  };

  // 三方四正内缘坐标（仅穿行于中宫边界内，绝不压盖星曜文字）
  const pTarget = courtEdgeAnchor(surr.target);
  const pOpp = courtEdgeAnchor(surr.opposite);
  const pCareer = courtEdgeAnchor(surr.career);
  const pWealth = courtEdgeAnchor(surr.wealth);

  return (
    <div
      className={`relative w-full rounded-[20px] p-[3px] shadow-sm ${
        isInk
          ? "bg-gradient-to-b from-[#2B3242] via-[#1C212D] to-[#232938]"
          : "bg-gradient-to-b from-[#D9CEB8] via-[#E5DCCB] to-[#D4C7AF]"
      }`}
    >
      <div
        className={`relative overflow-hidden rounded-[17px] border ${
          isInk ? "border-[#232938] bg-[#0F1219]" : "border-[#DFD5C2] bg-[#F7F2E7]"
        }`}
      >
        {/* 4×4 传统十二宫网格 */}
        <div className="relative grid grid-cols-4 grid-rows-4">
          {chart.palaces.map(renderPalaceCell)}

          {/* 中宫 2×2 · 天机中枢 */}
          <div
            style={{ gridRow: "2 / span 2", gridColumn: "2 / span 2" }}
            className={`relative flex flex-col justify-between p-2.5 sm:p-4 lg:p-5 border overflow-hidden ${
              isInk
                ? "border-[#232938] bg-[#0E1118]/95 text-slate-100"
                : "border-[#E2D9C8] bg-[#FAF6EC]/95 text-[#2C2520]"
            }`}
          >
            {/* 极克制的星盘罗盘底纹水印 */}
            <svg
              viewBox="0 0 200 200"
              aria-hidden="true"
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[180px] h-[180px] sm:w-[240px] sm:h-[240px] ${
                isInk ? "text-[#EBC87D] opacity-[0.045]" : "text-[#8B6F47] opacity-[0.06]"
              }`}
            >
              <circle cx="100" cy="100" r="92" fill="none" stroke="currentColor" strokeWidth="0.7" />
              <circle cx="100" cy="100" r="74" fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="3 4" />
              <circle cx="100" cy="100" r="46" fill="none" stroke="currentColor" strokeWidth="0.6" />
              <line x1="100" y1="8" x2="100" y2="192" stroke="currentColor" strokeWidth="0.5" />
              <line x1="8" y1="100" x2="192" y2="100" stroke="currentColor" strokeWidth="0.5" />
              <line x1="35" y1="35" x2="165" y2="165" stroke="currentColor" strokeWidth="0.4" />
              <line x1="165" y1="35" x2="35" y2="165" stroke="currentColor" strokeWidth="0.4" />
            </svg>

            {/* 顶部：命主名号 + 五行局印签 + 流派 */}
            <div className="relative z-10 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-serif-cn text-sm sm:text-lg font-bold tracking-wide truncate">
                      {chart.input.name || "未命名命盘"}
                    </span>
                    <span
                      className={`rounded-sm border px-1.5 py-0.5 font-serif-cn text-[10px] font-semibold ${
                        isInk
                          ? "border-[#EBC87D]/30 bg-[#EBC87D]/10 text-[#EBC87D]"
                          : "border-[#9E2A2B]/25 bg-[#9E2A2B]/[0.07] text-[#9E2A2B]"
                      }`}
                    >
                      {chart.gender}命 · {chart.fiveElements}
                    </span>
                  </div>
                  <div className={`mt-1 text-[10px] sm:text-[11px] leading-snug ${isInk ? "text-slate-400" : "text-[#6D6357]"}`}>
                    <span>公历 {chart.solarDate} {chart.shichen}</span>
                    {chart.trueSolar && (
                      <span className={`ml-1.5 ${isInk ? "text-[#52B788]" : "text-[#2D6A4F]"}`}>
                        真太阳 {chart.trueSolar.formattedTime}
                      </span>
                    )}
                    <div className="mt-0.5">
                      农历 {chart.lunarDate} · 属{chart.zodiac}
                      {horoscope ? ` · 虚岁 ${horoscope.nominalAge}` : ""}
                    </div>
                  </div>
                </div>
                <span
                  className={`hidden sm:inline-block shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${
                    isInk ? "border-white/10 text-slate-400" : "border-[#DCD2BF] text-[#7A7064]"
                  }`}
                >
                  {schoolMeta.shortName}
                </span>
              </div>

              {/* 四柱八字 · 经典竖排金石四栏 */}
              {baziPillars.length === 4 && (
                <div
                  className={`grid grid-cols-4 divide-x rounded-xl border py-1.5 sm:py-2 text-center ${
                    isInk
                      ? "border-white/[0.08] divide-white/[0.08] bg-white/[0.02]"
                      : "border-[#E4DBC8] divide-[#E4DBC8] bg-[#FFFDF8]/85"
                  }`}
                >
                  {["年柱", "月柱", "日柱", "时柱"].map((lbl, i) => (
                    <div key={lbl} className="flex flex-col items-center justify-center">
                      <span className={`text-[8.5px] sm:text-[9.5px] ${isInk ? "text-slate-500" : "text-[#9A8F80]"}`}>
                        {lbl}
                      </span>
                      <span
                        className={`font-serif-cn text-xs sm:text-[15px] font-bold tracking-widest mt-0.5 ${
                          isInk ? "text-[#F0D9A3]" : "text-[#2C2520]"
                        }`}
                      >
                        {baziPillars[i]}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* 命主身主 + 格局玉佩 */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] sm:text-[11px]">
                <span className={isInk ? "text-slate-400" : "text-[#6D6357]"}>
                  命主 <strong className={isInk ? "text-slate-100" : "text-[#2C2520]"}>{chart.soul}</strong>
                </span>
                <span className={isInk ? "text-slate-400" : "text-[#6D6357]"}>
                  身主 <strong className={isInk ? "text-slate-100" : "text-[#2C2520]"}>{chart.body}</strong>
                </span>
                {patterns.slice(0, 3).map((pt) => (
                  <span
                    key={pt.id}
                    title={`${pt.basis}：${pt.summary}`}
                    className={`rounded-sm border px-1.5 py-0.5 font-serif-cn text-[9.5px] font-semibold ${
                      pt.tone === "auspicious"
                        ? isInk
                          ? "border-[#52B788]/30 bg-[#52B788]/10 text-[#74C69D]"
                          : "border-[#2D6A4F]/25 bg-[#2D6A4F]/[0.07] text-[#2D6A4F]"
                        : pt.tone === "dynamic"
                          ? isInk
                            ? "border-[#D4A853]/30 bg-[#D4A853]/10 text-[#EBC87D]"
                            : "border-[#B68D40]/30 bg-[#B68D40]/[0.09] text-[#7C5B1B]"
                          : isInk
                            ? "border-[#C084D8]/30 bg-[#C084D8]/10 text-[#D8B4E8]"
                            : "border-[#6B3A7A]/25 bg-[#6B3A7A]/[0.07] text-[#6B3A7A]"
                    }`}
                  >
                    {pt.name}
                  </span>
                ))}
              </div>
            </div>

            {/* 底部：焦点宫位飞星四化直达栏 */}
            <div
              className={`relative z-10 mt-2 rounded-xl border p-2 sm:p-2.5 space-y-1.5 backdrop-blur-[2px] ${
                isInk
                  ? "border-white/[0.08] bg-[#141822]/85"
                  : "border-[#E4DBC8] bg-[#FFFDF8]/90"
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                <span className="font-serif-cn font-bold truncate">
                  {selectedPalace.name} [{selectedPalace.heavenlyStem}
                  {selectedPalace.earthlyBranch}] 飞化
                  {activeSlice ? ` · ${activeSlice.label}叠${activeSlice.palaceNames[selectedPalace.index]}` : ""}
                </span>
                <span className={`hidden sm:inline text-[10px] shrink-0 ${isInk ? "text-slate-400" : "text-[#8C8275]"}`}>
                  三方：{chart.palaces[surr.opposite]?.name}·{chart.palaces[surr.career]?.name}·{chart.palaces[surr.wealth]?.name}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1 text-[10px] sm:text-[11px]">
                {flyingRays.map((r) => (
                  <button
                    key={r.mutagen}
                    type="button"
                    onClick={() => onSelectPalace(r.toIndex)}
                    className={`flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left transition cursor-pointer ${
                      isInk ? "hover:bg-white/[0.07]" : "hover:bg-[#F3EDE2]"
                    }`}
                  >
                    <span
                      className={`zw-seal h-4 w-4 shrink-0 text-[9.5px] ${
                        isInk ? MUTAGEN_PALETTE[r.mutagen].sealInk : MUTAGEN_PALETTE[r.mutagen].sealXuan
                      }`}
                    >
                      {r.mutagen}
                    </span>
                    <span className="truncate">
                      {r.star} → <strong className="font-serif-cn">{r.toPalaceName}</strong>
                      {r.isOutwardSelf ? " ↗" : r.isInwardOpposite ? " ↙" : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 精致丝绸 SVG 矢量叠加层（严格约束在 100..300 中宫边界，绝不遮挡星曜文字） */}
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
                  id={`silk-arrow-${m}`}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="4.8"
                  markerHeight="4.8"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M 1 1.8 L 9.5 5 L 1 8.2 z"
                    fill={isInk ? MUTAGEN_PALETTE[m].strokeInk : MUTAGEN_PALETTE[m].strokeXuan}
                  />
                </marker>
              ))}
            </defs>

            {/* 三方四正细金/青墨虚线 */}
            <polygon
              points={`${pTarget.x},${pTarget.y} ${pCareer.x},${pCareer.y} ${pWealth.x},${pWealth.y}`}
              fill={isInk ? "rgba(235, 200, 125, 0.03)" : "rgba(45, 106, 79, 0.035)"}
              stroke={isInk ? "rgba(82, 183, 136, 0.28)" : "rgba(45, 106, 79, 0.28)"}
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            <line
              x1={pTarget.x}
              y1={pTarget.y}
              x2={pOpp.x}
              y2={pOpp.y}
              stroke={isInk ? "rgba(224, 109, 126, 0.35)" : "rgba(158, 42, 43, 0.28)"}
              strokeWidth="1.1"
              strokeDasharray="2.5 3.5"
            />

            {/* 宫干飞星丝绸弧线 */}
            {showFlyingLines &&
              flyingRays
                .filter((r) => !r.isOutwardSelf)
                .map((r, idx) => {
                  const { d, labelX, labelY } = buildSilkArc(r.fromIndex, r.toIndex, idx);
                  const stroke = isInk
                    ? MUTAGEN_PALETTE[r.mutagen].strokeInk
                    : MUTAGEN_PALETTE[r.mutagen].strokeXuan;
                  return (
                    <g key={`${r.fromIndex}-${r.toIndex}-${r.mutagen}`}>
                      <path
                        d={d}
                        fill="none"
                        stroke={stroke}
                        strokeWidth="1.45"
                        strokeOpacity={isInk ? 0.72 : 0.65}
                        markerEnd={`url(#silk-arrow-${r.mutagen})`}
                      />
                      <circle cx={labelX} cy={labelY} r="6.2" fill={stroke} fillOpacity="0.92" />
                      <text
                        x={labelX}
                        y={labelY + 2.6}
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="700"
                        fill="#FCF9F3"
                      >
                        {r.mutagen}
                      </text>
                    </g>
                  );
                })}
          </svg>
        </div>

        {/* 底部极简图例与快捷键栏 */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-[10.5px] ${
            isInk
              ? "border-[#232938] bg-[#0D1017] text-slate-500"
              : "border-[#E2D9C8] bg-[#F5EFE3] text-[#7A7064]"
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            {(["禄", "权", "科", "忌"] as MutagenType[]).map((m) => (
              <span key={m} className="inline-flex items-center gap-1">
                <span
                  className={`zw-seal h-3.5 w-3.5 text-[8.5px] ${
                    isInk ? MUTAGEN_PALETTE[m].sealInk : MUTAGEN_PALETTE[m].sealXuan
                  }`}
                >
                  {m}
                </span>
                <span>化{m}</span>
              </span>
            ))}
            <span className="font-mono text-[10px]">↗离心自化</span>
            <span className="font-mono text-[10px]">↙向心冲对宫</span>
          </div>
          <div className="hidden md:flex items-center gap-2.5 font-mono text-[10px] opacity-75">
            <span>←/→ 切宫</span>
            <span>1-6 运限</span>
            <span>F 飞星线</span>
            <span>T 宣纸/玄墨</span>
          </div>
        </div>
      </div>
    </div>
  );
}
