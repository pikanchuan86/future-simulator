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
  targetDate: string; // YYYY-MM-DD
  targetHour: number; // 0-23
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

  // 按大限起运年龄升序排列 12 个大限，方便一键跳转任意十年大限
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
      className={`rounded-2xl border p-3 sm:p-3.5 space-y-2.5 ${
        isInk
          ? "border-[#2a303d] bg-[#151820] text-slate-100"
          : "border-[#dfd5c3] bg-[#fffdf9] text-stone-800"
      }`}
    >
      {/* 第一行：六层运限切换 + 日期快调 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap" role="tablist" aria-label="运限层级">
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
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? isInk
                      ? "bg-amber-400 text-slate-950 font-semibold"
                      : "bg-[#8b2635] text-white font-semibold shadow-xs"
                    : isInk
                      ? "bg-white/5 text-slate-300 hover:bg-white/10"
                      : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                }`}
              >
                {l.label}
              </button>
            );
          })}
        </div>

        {/* 日期与时辰控制 */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <button
            type="button"
            title="前一年"
            onClick={() => onChangeDate(shiftDate(targetDate, -1))}
            className={`rounded-lg border p-1 cursor-pointer ${
              isInk ? "border-white/10 hover:bg-white/10" : "border-stone-300 hover:bg-stone-100"
            }`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <label className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs border-stone-300 dark:border-white/10">
            <Calendar className="w-3.5 h-3.5 opacity-60" />
            <input
              type="date"
              value={targetDate}
              onChange={(e) => e.target.value && onChangeDate(e.target.value)}
              className="bg-transparent font-mono text-xs outline-none w-[112px]"
            />
          </label>

          <button
            type="button"
            title="后一年"
            onClick={() => onChangeDate(shiftDate(targetDate, 1))}
            className={`rounded-lg border p-1 cursor-pointer ${
              isInk ? "border-white/10 hover:bg-white/10" : "border-stone-300 hover:bg-stone-100"
            }`}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {activeLayer === "hourly" && (
            <select
              aria-label="流时小时"
              value={targetHour}
              onChange={(e) => onChangeHour(Number(e.target.value))}
              className={`rounded-lg border px-1.5 py-1 text-xs bg-transparent ${
                isInk ? "border-white/15" : "border-stone-300"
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
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
              isInk
                ? "border-white/10 text-slate-300 hover:bg-white/10"
                : "border-stone-300 text-stone-600 hover:bg-stone-100"
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            今天
          </button>
        </div>
      </div>

      {/* 第二行：大限十年一键跳槽 + 流月 1-12 快速切换 */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          <span className={`text-[10.5px] shrink-0 mr-1 ${isInk ? "text-slate-400" : "text-stone-500"}`}>
            大限：
          </span>
          {decadals.map((p) => {
            const isCurrent = horoscope?.decadal.index === p.index;
            return (
              <button
                key={p.index}
                type="button"
                onClick={() => jumpToDecadal(p.decadal.range[0], p.index)}
                className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-mono transition cursor-pointer ${
                  isCurrent
                    ? isInk
                      ? "border-amber-400/70 bg-amber-400/15 text-amber-300 font-semibold"
                      : "border-amber-600 bg-amber-50 text-amber-900 font-semibold"
                    : isInk
                      ? "border-white/10 text-slate-300 hover:bg-white/10"
                      : "border-stone-200 text-stone-600 hover:bg-stone-100"
                }`}
              >
                {p.decadal.range[0]}-{p.decadal.range[1]}岁 · {p.name}
              </button>
            );
          })}
        </div>

        {(activeLayer === "monthly" || activeLayer === "yearly" || activeLayer === "daily") && (
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <span className={`text-[10.5px] shrink-0 mr-1 ${isInk ? "text-slate-400" : "text-stone-500"}`}>
              {curYear}年流月：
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
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-mono transition cursor-pointer ${
                    isCur
                      ? isInk
                        ? "bg-teal-400/20 text-teal-300 font-semibold"
                        : "bg-teal-600 text-white font-semibold"
                      : isInk
                        ? "bg-white/5 text-slate-300 hover:bg-white/10"
                        : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                  }`}
                >
                  {m}月
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 第三行：当前运限四化摘要 */}
      {activeSlice && (
        <div
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-2.5 py-1.5 text-[11px] ${
            isInk ? "bg-white/[0.04] text-slate-300" : "bg-[#f7f2e8] text-stone-700"
          }`}
        >
          <span className="font-semibold">
            {activeSlice.label}命宫：{activeSlice.heavenlyStem}
            {activeSlice.earthlyBranch}（叠{chart.palaces[activeSlice.index]?.name}）
          </span>
          <span className="inline-flex items-center gap-1.5 flex-wrap">
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
              禄·{activeSlice.mutagen[0]}
            </span>
            <span className="text-red-600 dark:text-red-400 font-semibold">
              权·{activeSlice.mutagen[1]}
            </span>
            <span className="text-blue-600 dark:text-blue-400 font-semibold">
              科·{activeSlice.mutagen[2]}
            </span>
            <span className="text-purple-600 dark:text-purple-400 font-semibold">
              忌·{activeSlice.mutagen[3]}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
