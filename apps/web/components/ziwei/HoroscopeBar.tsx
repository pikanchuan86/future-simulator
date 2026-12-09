"use client";

import React from "react";
import { Calendar, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import type {
  AstrolabeTheme,
  HoroscopeLayer,
  HoroscopeSnapshot,
  ZiweiFullChart,
} from "@/lib/ziwei";

type Props = {
  chart: ZiweiFullChart;
  horoscope: HoroscopeSnapshot | null;
  activeLayer: HoroscopeLayer;
  onChangeLayer: (layer: HoroscopeLayer) => void;
  targetDate: string;
  targetHour: number;
  onChangeDate: (date: string) => void;
  onChangeHour: (hour: number) => void;
  onSelectPalace: (index: number) => void;
  theme: AstrolabeTheme;
};

const LAYERS: Array<{ id: HoroscopeLayer; label: string }> = [
  { id: "origin", label: "本命" },
  { id: "decadal", label: "大限" },
  { id: "yearly", label: "流年" },
  { id: "monthly", label: "流月" },
  { id: "daily", label: "流日" },
  { id: "hourly", label: "流时" },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function shiftDate(dateStr: string, deltaYears: number, deltaMonths = 0, deltaDays = 0): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y + deltaYears, (m || 1) - 1 + deltaMonths, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function HoroscopeBar({
  chart,
  horoscope,
  activeLayer,
  onChangeLayer,
  targetDate,
  targetHour,
  onChangeDate,
  onChangeHour,
  onSelectPalace,
  theme,
}: Props) {
  const isInk = theme === "ink";
  const birthYear = Number(chart.solarDate.split("-")[0]) || 1990;
  const [curYear, curMonth] = targetDate.split("-").map(Number);

  const decadals = [...chart.palaces]
    .filter((p) => p.decadal.range[1] > 0)
    .sort((a, b) => a.decadal.range[0] - b.decadal.range[0])
    .slice(0, 8);

  const jumpToDecadal = (startAge: number, palaceIndex: number) => {
    const year = Math.max(1900, Math.min(2100, birthYear + Math.max(0, startAge - 1)));
    onChangeDate(`${year}-${pad2(curMonth || 6)}-15`);
    onChangeLayer("decadal");
    onSelectPalace(palaceIndex);
  };

  const activeSlice = horoscope && activeLayer !== "origin" ? horoscope[activeLayer] : null;

  return (
    <div
      className={`w-full min-w-0 max-w-full overflow-hidden rounded-2xl border p-2.5 sm:p-4 space-y-2.5 sm:space-y-3 ${
        isInk
          ? "border-[#232938] bg-[#11141C] text-slate-100"
          : "border-[#E2D9C8] bg-[#FCF9F3] text-[#2C2520]"
      }`}
    >
      {/* 顶行：六层运限分段器 + 日期精调 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          className={`inline-flex items-center rounded-xl p-0.5 border ${
            isInk ? "border-white/[0.08] bg-[#0B0D12]" : "border-[#E4DBC8] bg-[#F3EDE2]"
          }`}
          role="tablist"
          aria-label="运限层级"
        >
          {LAYERS.map((l) => {
            const active = activeLayer === l.id;
            return (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  onChangeLayer(l.id);
                  if (horoscope && l.id !== "origin") {
                    onSelectPalace(horoscope[l.id].index);
                  }
                }}
                className={`rounded-[9px] px-2.5 sm:px-3 py-1 font-serif-cn text-xs transition cursor-pointer ${
                  active
                    ? isInk
                      ? "bg-[#EBC87D] text-[#0B0D12] font-bold shadow-xs"
                      : "bg-[#9E2A2B] text-[#FCF9F3] font-bold shadow-xs"
                    : isInk
                      ? "text-slate-400 hover:text-slate-200"
                      : "text-[#6D6357] hover:text-[#2C2520]"
                }`}
              >
                {l.label}
              </button>
            );
          })}
        </div>

        {/* 日期与时辰微调 */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <button
            type="button"
            title="前一年"
            onClick={() => onChangeDate(shiftDate(targetDate, -1))}
            className={`rounded-lg border p-1.5 cursor-pointer transition ${
              isInk
                ? "border-white/10 text-slate-300 hover:bg-white/[0.06]"
                : "border-[#DFD5C2] text-[#6D6357] hover:bg-[#F3EDE2]"
            }`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <label
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              isInk ? "border-white/10 bg-[#0B0D12]" : "border-[#DFD5C2] bg-[#FFFDF8]"
            }`}
          >
            <Calendar className="w-3.5 h-3.5 opacity-55" />
            <input
              type="date"
              value={targetDate}
              onChange={(e) => e.target.value && onChangeDate(e.target.value)}
              className="bg-transparent font-mono tabular-nums text-xs outline-none w-[112px]"
            />
          </label>

          <button
            type="button"
            title="后一年"
            onClick={() => onChangeDate(shiftDate(targetDate, 1))}
            className={`rounded-lg border p-1.5 cursor-pointer transition ${
              isInk
                ? "border-white/10 text-slate-300 hover:bg-white/[0.06]"
                : "border-[#DFD5C2] text-[#6D6357] hover:bg-[#F3EDE2]"
            }`}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {activeLayer === "hourly" && (
            <select
              aria-label="流时小时"
              value={targetHour}
              onChange={(e) => onChangeHour(Number(e.target.value))}
              className={`rounded-lg border px-2 py-1 text-xs font-mono bg-transparent ${
                isInk ? "border-white/15" : "border-[#DFD5C2]"
              }`}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h} className="text-stone-900">
                  {pad2(h)}:00
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => {
              onChangeDate(todayIso());
              onChangeHour(new Date().getHours());
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer transition ${
              isInk
                ? "border-white/10 text-slate-300 hover:bg-white/[0.06]"
                : "border-[#DFD5C2] text-[#6D6357] hover:bg-[#F3EDE2]"
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            今天
          </button>
        </div>
      </div>

      {/* 大限十年横向标尺 + 流月切槽 */}
      <div className="space-y-2">
        <div className="zw-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className={`font-serif-cn text-[11px] shrink-0 mr-0.5 ${isInk ? "text-slate-500" : "text-[#8C8275]"}`}>
            大限
          </span>
          {decadals.map((p) => {
            const isCurrent = horoscope?.decadal.index === p.index;
            return (
              <button
                key={p.index}
                type="button"
                onClick={() => jumpToDecadal(p.decadal.range[0], p.index)}
                className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-mono tabular-nums transition cursor-pointer ${
                  isCurrent
                    ? isInk
                      ? "border-[#EBC87D]/60 bg-[#EBC87D]/15 text-[#EBC87D] font-bold"
                      : "border-[#9E2A2B]/50 bg-[#9E2A2B]/[0.08] text-[#9E2A2B] font-bold"
                    : isInk
                      ? "border-white/[0.08] text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
                      : "border-[#E6DEC9] bg-[#FFFDF8] text-[#6D6357] hover:border-[#CBBFA8]"
                }`}
              >
                {p.decadal.range[0]}-{p.decadal.range[1]}岁 · <span className="font-serif-cn">{p.name}</span>
              </button>
            );
          })}
        </div>

        {(activeLayer === "monthly" || activeLayer === "yearly" || activeLayer === "daily") && (
          <div className="zw-no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5">
            <span className={`font-serif-cn text-[11px] shrink-0 mr-0.5 ${isInk ? "text-slate-500" : "text-[#8C8275]"}`}>
              {curYear}流月
            </span>
            {Array.from({ length: 12 }, (_, idx) => {
              const m = idx + 1;
              const isCur = curMonth === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    onChangeDate(`${curYear}-${pad2(m)}-15`);
                    onChangeLayer("monthly");
                  }}
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums transition cursor-pointer ${
                    isCur
                      ? isInk
                        ? "bg-[#52B788]/20 text-[#74C69D] font-bold ring-1 ring-[#52B788]/40"
                        : "bg-[#2D6A4F] text-[#FCF9F3] font-bold"
                      : isInk
                        ? "bg-white/[0.04] text-slate-400 hover:text-slate-200"
                        : "bg-[#F3EDE2] text-[#6D6357] hover:bg-[#E9E0D0]"
                  }`}
                >
                  {m}月
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 当前运限四化矿物色条 */}
      {activeSlice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
            isInk
              ? "border-white/[0.08] bg-[#0D1017] text-slate-300"
              : "border-[#E6DEC9] bg-[#F6F0E4] text-[#4A4239]"
          }`}
        >
          <span className="font-serif-cn font-bold">
            {activeSlice.label}命宫：{activeSlice.heavenlyStem}
            {activeSlice.earthlyBranch}（叠{chart.palaces[activeSlice.index]?.name}）
          </span>
          <span className="inline-flex items-center gap-2.5 flex-wrap font-serif-cn font-semibold">
            <span className={isInk ? "text-[#52B788]" : "text-[#2D6A4F]"}>禄·{activeSlice.mutagen[0]}</span>
            <span className={isInk ? "text-[#E06D7E]" : "text-[#A4243B]"}>权·{activeSlice.mutagen[1]}</span>
            <span className={isInk ? "text-[#6CA6CD]" : "text-[#26547C]"}>科·{activeSlice.mutagen[2]}</span>
            <span className={isInk ? "text-[#C084D8]" : "text-[#6B3A7A]"}>忌·{activeSlice.mutagen[3]}</span>
          </span>
        </div>
      )}
    </div>
  );
}
