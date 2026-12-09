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

// 东方矿物四化色系：松石绿(禄) · 朱砂绛(权) · 靛青蓝(科) · 绛紫(忌)
const MUTAGEN_PALETTE: Record<
  MutagenType,
  { strokeXuan: string; strokeInk: string; sealXuan: string; sealInk: string; textXuan: string; textInk: string }
> = {
  禄: {
    strokeXuan: "#2D6A4F",
    strokeInk: "#52B788",
    sealXuan: "bg-[#2D6A4F] text-[#FCF9F3]",
    sealInk: "bg-[#2D6A4F]/90 text-[#D8F3DC]",
    textXuan: "text-[#2D6A4F]",
    textInk: "text-[#52B788]",
  },
  权: {
    strokeXuan: "#A4243B",
    strokeInk: "#E06D7E",
    sealXuan: "bg-[#A4243B] text-[#FCF9F3]",
    sealInk: "bg-[#9E2A2B]/90 text-[#FFE5E8]",
    textXuan: "text-[#A4243B]",
    textInk: "text-[#E06D7E]",
  },
  科: {
    strokeXuan: "#26547C",
    strokeInk: "#6CA6CD",
    sealXuan: "bg-[#26547C] text-[#FCF9F3]",
    sealInk: "bg-[#26547C]/90 text-[#DBEAFE]",
    textXuan: "text-[#26547C]",
    textInk: "text-[#6CA6CD]",
  },
  忌: {
    strokeXuan: "#6B3A7A",
    strokeInk: "#C084D8",
    sealXuan: "bg-[#6B3A7A] text-[#FCF9F3]",
    sealInk: "bg-[#6B3A7A]/90 text-[#F3E8FF]",
    textXuan: "text-[#6B3A7A]",
    textInk: "text-[#C084D8]",
  },
};

const LAYER_SHORT: Record<Exclude<HoroscopeLayer, "origin">, { short: string; xuan: string; ink: string }> = {
  decadal: { short: "大", xuan: "text-[#8A611C]", ink: "text-[#E8C57B]" },
  yearly: { short: "流", xuan: "text-[#26547C]", ink: "text-[#7FB5E0]" },
  monthly: { short: "月", xuan: "text-[#2D6A4F]", ink: "text-[#6CC49B]" },
  daily: { short: "日", xuan: "text-[#6B3A7A]", ink: "text-[#CFA0E6]" },
  hourly: { short: "时", xuan: "text-[#A4243B]", ink: "text-[#E88493]" },
};

// 精准锚定在 12 宫紧贴中宫 2×2 的内缘点（仅在 100..300 中宫内缘连线，绝不压盖宫格文字）
function courtEdgeAnchor(palaceIndex: number): { x: number; y: number } {
  const { row, col } = PALACE_GRID_POS[palaceIndex];
  if (row === 0 && col === 0) return { x: 100, y: 100 };
  if (row === 0 && col === 3) return { x: 300, y: 100 };
  if (row === 3 && col === 0) return { x: 100, y: 300 };
  if (row === 3 && col === 3) return { x: 300, y: 300 };
  if (row === 0) return { x: col * 100 + 50, y: 100 };
  if (row === 3) return { x: col * 100 + 50, y: 300 };
  if (col === 0) return { x: 100, y: row * 100 + 50 };
  return { x: 300, y: row * 100 + 50 };
}

function buildSubtleArc(fromIdx: number, toIdx: number, offsetIndex: number): string {
  const a = courtEdgeAnchor(fromIdx);
  const b = courtEdgeAnchor(toIdx);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  // 贴近中宫外沿轻弯，避开中宫正中央文本区
  const bend = 0.14 + offsetIndex * 0.04;
  const cx = mx + (200 - mx) * bend + (offsetIndex - 1.5) * 3;
  const cy = my + (200 - my) * bend + (offsetIndex - 1.5) * 3;
  return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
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
        ? "bg-[#1A202D] shadow-[inset_0_0_0_1.5px_#EBC87D] z-10"
        : isOpposite
          ? "bg-[#161923] shadow-[inset_0_0_0_1px_rgba(224,109,126,0.38)]"
          : isTrine
            ? "bg-[#131922] shadow-[inset_0_0_0_1px_rgba(82,183,136,0.30)]"
            : "bg-[#11141C] hover:bg-[#161B25]"
      : isTarget
        ? "bg-[#FFF8EB] shadow-[inset_0_0_0_1.5px_#9E2A2B] z-10"
        : isOpposite
          ? "bg-[#FDF5F4] shadow-[inset_0_0_0_1px_rgba(164,36,59,0.28)]"
          : isTrine
            ? "bg-[#F3F8F5] shadow-[inset_0_0_0_1px_rgba(45,106,79,0.28)]"
            : "bg-[#FCF9F3] hover:bg-[#F7F1E5]";

    const cellBorder = isInk ? "border-[#222836]" : "border-[#E0D6C3]";

    return (
      <button
        key={p.index}
        type="button"
        onClick={() => onSelectPalace(p.index)}
        style={{ gridRow: pos.row + 1, gridColumn: pos.col + 1 }}
        aria-pressed={isTarget}
        data-palace-index={p.index}
        data-palace-name={p.name}
        className={`relative flex flex-col justify-between text-left border-[0.5px] ${cellBorder} ${surfaceCls} p-1 sm:p-2 transition-colors duration-150 h-full w-full min-w-0 overflow-hidden cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-amber-500`}
      >
        {/* 上半区：竖排星曜（文墨天机黄金密度，绝不挤出边界） */}
        <div className="flex items-start justify-between gap-0.5 min-w-0 w-full">
          <div className="flex items-start gap-[2px] sm:gap-1 min-w-0 overflow-hidden">
            {/* 主星竖排 */}
            {p.majorStars.length > 0 ? (
              p.majorStars.map((s) => {
                const originMut = s.mutagen as MutagenType | "";
                const activeMut = activeMutagenMap.get(s.name);
                return (
                  <div key={s.name} className="flex flex-col items-center shrink-0">
                    <span
                      className={`zw-vtext font-serif-cn text-[11.5px] sm:text-[14.5px] font-bold leading-[1.06] ${
                        isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"
                      }`}
                    >
                      {s.name}
                    </span>
                    {s.brightness && (
                      <span
                        className={`mt-[1px] text-[8px] sm:text-[9.5px] leading-none font-serif-cn ${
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
                        className={`zw-seal mt-[2px] h-[12px] w-[12px] sm:h-[15px] sm:w-[15px] text-[8.5px] sm:text-[10px] ${
                          isInk ? MUTAGEN_PALETTE[originMut].sealInk : MUTAGEN_PALETTE[originMut].sealXuan
                        }`}
                      >
                        {originMut}
                      </span>
                    )}
                    {activeMut && activeLayer !== "origin" && (
                      <span
                        title={`${activeSlice?.label}化${activeMut}`}
                        className={`mt-[1px] text-[8px] sm:text-[9px] font-bold leading-none ${
                          isInk ? LAYER_SHORT[activeLayer].ink : LAYER_SHORT[activeLayer].xuan
                        }`}
                      >
                        {LAYER_SHORT[activeLayer].short}
                        {activeMut}
                      </span>
                    )}
                  </div>
                );
              })
            ) : (
              <span
                className={`zw-vtext font-serif-cn text-[10px] sm:text-[11px] opacity-35 pt-0.5 ${
                  isInk ? "text-slate-400" : "text-stone-500"
                }`}
              >
                空宫
              </span>
            )}

            {/* 辅煞星竖排 */}
            {p.minorStars.length > 0 && (
              <div className="flex items-start gap-[1.5px] sm:gap-1 pl-[2px] sm:pl-1">
                {p.minorStars.slice(0, 4).map((s) => {
                  const originMut = s.mutagen as MutagenType | "";
                  const activeMut = activeMutagenMap.get(s.name);
                  const isTough = TOUGH_STARS.has(s.name);
                  return (
                    <div key={s.name} className="flex flex-col items-center shrink-0">
                      <span
                        className={`zw-vtext text-[9px] sm:text-[10.5px] leading-[1.06] ${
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
                          className={`zw-seal mt-[1px] h-[11px] w-[11px] text-[7.5px] ${
                            isInk ? MUTAGEN_PALETTE[originMut].sealInk : MUTAGEN_PALETTE[originMut].sealXuan
                          }`}
                        >
                          {originMut}
                        </span>
                      )}
                      {activeMut && activeLayer !== "origin" && (
                        <span
                          className={`mt-[1px] text-[7.5px] font-bold leading-none ${
                            isInk ? LAYER_SHORT[activeLayer].ink : LAYER_SHORT[activeLayer].xuan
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

          {/* 右上角：紧凑单字标记（飞星落宫印 + 自化符号） */}
          <div className="flex flex-col items-end gap-[2px] shrink-0">
            {showFlyingLines &&
              incomingRays.map((r) => (
                <span
                  key={`ray-${r.mutagen}`}
                  title={`宫干飞化${r.mutagen}(${r.star})入本宫`}
                  className={`zw-seal h-[13px] w-[13px] sm:h-[15px] sm:w-[15px] text-[8.5px] sm:text-[9.5px] shadow-xs ${
                    isInk ? MUTAGEN_PALETTE[r.mutagen].sealInk : MUTAGEN_PALETTE[r.mutagen].sealXuan
                  }`}
                >
                  {r.mutagen}
                </span>
              ))}
            {p.outwardSelfMutagens.slice(0, 1).map((m) => (
              <span
                key={`out-${m.mutagen}`}
                title={`离心自化${m.mutagen}(${m.star})`}
                className={`font-mono text-[8px] sm:text-[9px] font-bold leading-none ${
                  isInk ? MUTAGEN_PALETTE[m.mutagen].textInk : MUTAGEN_PALETTE[m.mutagen].textXuan
                }`}
              >
                ↗{m.mutagen}
              </span>
            ))}
            {p.inwardSelfMutagens.slice(0, 1).map((m) => (
              <span
                key={`in-${m.mutagen}`}
                title={`向心自化${m.mutagen}(${m.star}冲对宫)`}
                className={`font-mono text-[8px] sm:text-[9px] leading-none opacity-75 ${
                  isInk ? MUTAGEN_PALETTE[m.mutagen].textInk : MUTAGEN_PALETTE[m.mutagen].textXuan
                }`}
              >
                ↙{m.mutagen}
              </span>
            ))}
          </div>
        </div>

        {/* 中下辅区：杂曜（仅桌面）+ 流曜单行 */}
        <div className="min-w-0 w-full space-y-0.5">
          {showAdjectiveStars && p.adjectiveStars.length > 0 && (
            <div
              className={`hidden sm:block truncate text-[9.5px] leading-tight ${
                isInk ? "text-slate-500" : "text-[#8C8275]"
              }`}
            >
              {p.adjectiveStars.slice(0, 5).map((s) => s.name).join(" ")}
            </div>
          )}

          {flowStars.length > 0 && activeLayer !== "origin" && (
            <div
              className={`truncate text-[8.5px] sm:text-[9.5px] leading-tight ${
                isInk ? "text-[#74C69D]" : "text-[#2D6A4F] font-medium"
              }`}
            >
              {flowStars.slice(0, 3).map((s) => s.name).join(" ")}
            </div>
          )}
        </div>

        {/* 底栏：文墨天机式紧凑三段宫脚（严格不折行！） */}
        <div className="w-full min-w-0 pt-0.5">
          {/* 叠宫名（小字居中浮在宫名上方，绝不占宽） */}
          {overlayName && activeLayer !== "origin" && (
            <div
              className={`text-center text-[8.5px] sm:text-[10px] font-semibold leading-none mb-[2px] truncate ${
                isInk ? LAYER_SHORT[activeLayer].ink : LAYER_SHORT[activeLayer].xuan
              }`}
            >
              {LAYER_SHORT[activeLayer].short}
              {overlayName.replace(/宫$/, "")}
            </div>
          )}

          <div
            className={`flex items-baseline justify-between gap-0.5 pt-[3px] border-t ${
              isInk ? "border-white/[0.08]" : "border-[#E6DEC9]"
            }`}
          >
            <span
              className={`font-mono tabular-nums whitespace-nowrap text-[8px] sm:text-[10px] leading-none ${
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

            <span className="inline-flex items-center gap-[2px] whitespace-nowrap">
              <span
                className={`font-serif-cn text-[10.5px] sm:text-[13px] font-bold leading-none ${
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
                  className={`zw-seal px-[3px] py-[1px] text-[7.5px] sm:text-[8.5px] ${
                    isInk ? "bg-[#9E2A2B] text-[#FFE5E8]" : "bg-[#9E2A2B] text-[#FCF9F3]"
                  }`}
                >
                  身
                </span>
              )}
            </span>

            <span
              className={`font-serif-cn whitespace-nowrap text-[9px] sm:text-[11.5px] font-semibold leading-none ${
                isInk ? "text-slate-400" : "text-[#5C5349]"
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

  // 三方四正坐标（严格在中宫 100..300 边界）
  const pTarget = courtEdgeAnchor(surr.target);
  const pOpp = courtEdgeAnchor(surr.opposite);
  const pCareer = courtEdgeAnchor(surr.career);
  const pWealth = courtEdgeAnchor(surr.wealth);

  return (
    <div className="w-full space-y-2">
      {/* 4×4 严丝合缝等高命盘容器：手机端满宽零浪费，桌面端精致装裱 */}
      <div
        className={`relative w-full overflow-hidden border-y sm:border sm:rounded-[18px] shadow-xs ${
          isInk ? "border-[#222836] bg-[#0F1219]" : "border-[#DFD5C2] bg-[#F7F2E7]"
        }`}
      >
        <div
          className="relative grid w-full grid-cols-[repeat(4,minmax(0,1fr))] grid-rows-[repeat(4,122px)] sm:grid-rows-[repeat(4,158px)] lg:grid-rows-[repeat(4,172px)]"
        >
          {chart.palaces.map(renderPalaceCell)}

          {/* 中宫 2×2 · 极度克制的高级天机中枢（严格 fit 在 2 行高度内，绝不撑破行高！） */}
          <div
            style={{ gridRow: "2 / span 2", gridColumn: "2 / span 2" }}
            className={`relative flex flex-col justify-between p-2 sm:p-4 border-[0.5px] overflow-hidden min-w-0 ${
              isInk
                ? "border-[#222836] bg-[#0D1017] text-slate-100"
                : "border-[#E0D6C3] bg-[#FAF6EC] text-[#2C2520]"
            }`}
          >
            {/* 极浅罗盘星轨水印 */}
            <svg
              viewBox="0 0 200 200"
              aria-hidden="true"
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[150px] h-[150px] sm:w-[220px] sm:h-[220px] ${
                isInk ? "text-[#EBC87D] opacity-[0.04]" : "text-[#8B6F47] opacity-[0.055]"
              }`}
            >
              <circle cx="100" cy="100" r="90" fill="none" stroke="currentColor" strokeWidth="0.7" />
              <circle cx="100" cy="100" r="68" fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="3 4" />
              <circle cx="100" cy="100" r="40" fill="none" stroke="currentColor" strokeWidth="0.5" />
            </svg>

            {/* 顶部：命主名 + 性别五行局 */}
            <div className="relative z-10 text-center space-y-1">
              <div className="flex items-center justify-center gap-1.5 min-w-0">
                <span className="font-serif-cn text-[12.5px] sm:text-base font-bold truncate">
                  {chart.input.name || "未命名命盘"}
                </span>
                <span
                  className={`shrink-0 rounded-sm px-1 py-[1px] font-serif-cn text-[9px] sm:text-[10.5px] font-semibold ${
                    isInk
                      ? "bg-[#EBC87D]/15 text-[#EBC87D]"
                      : "bg-[#9E2A2B]/10 text-[#9E2A2B]"
                  }`}
                >
                  {chart.gender}·{chart.fiveElements}
                </span>
              </div>

              <div className={`text-[9.5px] sm:text-[11px] leading-tight space-y-0.5 ${isInk ? "text-slate-400" : "text-[#6D6357]"}`}>
                <div className="truncate">
                  公历 {chart.solarDate} {chart.shichen}
                  {chart.trueSolar ? ` · 真阳${chart.trueSolar.formattedTime}` : ""}
                </div>
                <div className="truncate">
                  农历 {chart.lunarDate}
                  {horoscope ? ` · ${horoscope.nominalAge}岁` : ""}
                </div>
              </div>
            </div>

            {/* 中央：四柱八字金石四栏（紧凑清晰，手机端 100% 完整不截断） */}
            {baziPillars.length === 4 && (
              <div
                className={`relative z-10 grid grid-cols-4 divide-x rounded-lg border py-1 sm:py-2 text-center my-1 ${
                  isInk
                    ? "border-white/[0.08] divide-white/[0.08] bg-white/[0.02]"
                    : "border-[#E4DBC8] divide-[#E4DBC8] bg-[#FFFDF8]/90"
                }`}
              >
                {["年", "月", "日", "时"].map((lbl, i) => (
                  <div key={lbl} className="flex flex-col items-center leading-tight">
                    <span className={`text-[8px] sm:text-[9.5px] ${isInk ? "text-slate-500" : "text-[#9A8F80]"}`}>
                      {lbl}柱
                    </span>
                    <span
                      className={`font-serif-cn text-[11px] sm:text-[15px] font-bold mt-0.5 ${
                        isInk ? "text-[#F0D9A3]" : "text-[#2C2520]"
                      }`}
                    >
                      {baziPillars[i]}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* 底部：命主身主 + 格局玉佩（桌面端同时展示飞星速览） */}
            <div className="relative z-10 space-y-1 text-center">
              <div className={`flex items-center justify-center gap-2 text-[9.5px] sm:text-[11px] ${isInk ? "text-slate-400" : "text-[#6D6357]"}`}>
                <span>命主 <strong className={isInk ? "text-slate-100" : "text-[#2C2520]"}>{chart.soul}</strong></span>
                <span>身主 <strong className={isInk ? "text-slate-100" : "text-[#2C2520]"}>{chart.body}</strong></span>
                <span className="hidden sm:inline opacity-75">· {schoolMeta.shortName}</span>
              </div>

              {patterns.length > 0 && (
                <div className="flex items-center justify-center gap-1 flex-wrap overflow-hidden max-h-[20px] sm:max-h-[42px]">
                  {patterns.slice(0, 2).map((pt) => (
                    <span
                      key={pt.id}
                      title={`${pt.basis}：${pt.summary}`}
                      className={`rounded-sm border px-1.5 py-[1px] font-serif-cn text-[9px] sm:text-[10px] font-semibold ${
                        pt.tone === "auspicious"
                          ? isInk
                            ? "border-[#52B788]/30 bg-[#52B788]/10 text-[#74C69D]"
                            : "border-[#2D6A4F]/25 bg-[#2D6A4F]/[0.07] text-[#2D6A4F]"
                          : isInk
                            ? "border-[#D4A853]/30 bg-[#D4A853]/10 text-[#EBC87D]"
                            : "border-[#B68D40]/30 bg-[#B68D40]/[0.09] text-[#7C5B1B]"
                      }`}
                    >
                      {pt.name}
                    </span>
                  ))}
                </div>
              )}

              {/* 桌面端中宫下方保留极净飞星直达（手机端移到盘外条，绝不拥挤！） */}
              <div
                className={`hidden sm:grid grid-cols-2 gap-1 pt-1.5 mt-1 border-t text-left text-[10.5px] ${
                  isInk ? "border-white/[0.08]" : "border-[#E4DBC8]"
                }`}
              >
                {flyingRays.map((r) => (
                  <button
                    key={r.mutagen}
                    type="button"
                    onClick={() => onSelectPalace(r.toIndex)}
                    className={`flex items-center gap-1 rounded px-1 py-0.5 cursor-pointer transition ${
                      isInk ? "hover:bg-white/[0.06]" : "hover:bg-[#F3EDE2]"
                    }`}
                  >
                    <span
                      className={`zw-seal h-3.5 w-3.5 shrink-0 text-[8.5px] ${
                        isInk ? MUTAGEN_PALETTE[r.mutagen].sealInk : MUTAGEN_PALETTE[r.mutagen].sealXuan
                      }`}
                    >
                      {r.mutagen}
                    </span>
                    <span className="truncate">
                      {r.star}→<strong className="font-serif-cn">{r.toPalaceName}</strong>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 极清透 SVG 矢量层：只画超细透明三方四正与飞星细线，绝不放粗大圆圈遮挡文字！ */}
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
                  id={`fine-arrow-${m}`}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="4.2"
                  markerHeight="4.2"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M 1 2 L 9.5 5 L 1 8 z"
                    fill={isInk ? MUTAGEN_PALETTE[m].strokeInk : MUTAGEN_PALETTE[m].strokeXuan}
                  />
                </marker>
              ))}
            </defs>

            {/* 三方四正极细虚线（不抢戏） */}
            <polygon
              points={`${pTarget.x},${pTarget.y} ${pCareer.x},${pCareer.y} ${pWealth.x},${pWealth.y}`}
              fill="none"
              stroke={isInk ? "rgba(82, 183, 136, 0.22)" : "rgba(45, 106, 79, 0.20)"}
              strokeWidth="0.9"
              strokeDasharray="3 4"
            />
            <line
              x1={pTarget.x}
              y1={pTarget.y}
              x2={pOpp.x}
              y2={pOpp.y}
              stroke={isInk ? "rgba(224, 109, 126, 0.26)" : "rgba(158, 42, 43, 0.22)"}
              strokeWidth="1"
              strokeDasharray="2.5 3.5"
            />

            {/* 细丝飞星弧线（无遮挡大圆印，落点已由目标宫右上角小方印清晰标明） */}
            {showFlyingLines &&
              flyingRays
                .filter((r) => !r.isOutwardSelf)
                .map((r, idx) => {
                  const d = buildSubtleArc(r.fromIndex, r.toIndex, idx);
                  const stroke = isInk
                    ? MUTAGEN_PALETTE[r.mutagen].strokeInk
                    : MUTAGEN_PALETTE[r.mutagen].strokeXuan;
                  return (
                    <path
                      key={`${r.fromIndex}-${r.toIndex}-${r.mutagen}`}
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth="1.15"
                      strokeOpacity={isInk ? 0.5 : 0.42}
                      markerEnd={`url(#fine-arrow-${r.mutagen})`}
                    />
                  );
                })}
          </svg>
        </div>

        {/* 底部紧致焦点飞化条（手机端一眼看清当前宫 4 条飞星并点击跳宫，桌面端作图例栏） */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-t px-2.5 sm:px-3.5 py-2 text-[10.5px] ${
            isInk
              ? "border-[#222836] bg-[#0B0E14] text-slate-400"
              : "border-[#E0D6C3] bg-[#F5EFE3] text-[#6D6357]"
          }`}
        >
          {/* 手机端：当前选中宫位的飞化四化直达 */}
          <div className="flex sm:hidden items-center justify-between w-full gap-1">
            <span className="font-serif-cn font-bold text-[11px] shrink-0">
              {selectedPalace.name}[{selectedPalace.heavenlyStem}]:
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto zw-no-scrollbar">
              {flyingRays.map((r) => (
                <button
                  key={r.mutagen}
                  type="button"
                  onClick={() => onSelectPalace(r.toIndex)}
                  className="inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                >
                  <span
                    className={`zw-seal h-3.5 w-3.5 text-[8.5px] ${
                      isInk ? MUTAGEN_PALETTE[r.mutagen].sealInk : MUTAGEN_PALETTE[r.mutagen].sealXuan
                    }`}
                  >
                    {r.mutagen}
                  </span>
                  <span className="font-serif-cn text-[10.5px] font-semibold">{r.toPalaceName}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 桌面端：四化图例 + 快捷键 */}
          <div className="hidden sm:flex flex-wrap items-center gap-x-3.5 gap-y-1">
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
            <span>T 主题</span>
          </div>
        </div>
      </div>
    </div>
  );
}
