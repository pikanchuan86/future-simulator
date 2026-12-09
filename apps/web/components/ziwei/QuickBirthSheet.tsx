"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { CITY_PRESETS, type Gender, type ParsedBirthHint } from "@/lib/ziwei";

type Props = {
  open: boolean;
  isInk: boolean;
  initial?: ParsedBirthHint | null;
  onClose: () => void;
  onSubmit: (hint: ParsedBirthHint, spokenSummary: string) => void;
};

const SHICHEN_OPTIONS: { label: string; hour: number }[] = [
  { label: "早子 (00-01)", hour: 0 },
  { label: "丑时 (01-03)", hour: 2 },
  { label: "寅时 (03-05)", hour: 4 },
  { label: "卯时 (05-07)", hour: 6 },
  { label: "辰时 (07-09)", hour: 8 },
  { label: "巳时 (09-11)", hour: 10 },
  { label: "午时 (11-13)", hour: 12 },
  { label: "未时 (13-15)", hour: 14 },
  { label: "申时 (15-17)", hour: 16 },
  { label: "酉时 (17-19)", hour: 18 },
  { label: "戌时 (19-21)", hour: 20 },
  { label: "亥时 (21-23)", hour: 22 },
  { label: "晚子 (23-24)", hour: 23 },
];

/**
 * 极简「报生辰」底抽屉：绝不出现在首页，仅在先生询问生辰或用户在侧栏修改本人资料时轻唤出。
 */
export function QuickBirthSheet({ open, isInk, initial, onClose, onSubmit }: Props) {
  const [calendar, setCalendar] = useState<"solar" | "lunar">(initial?.calendar ?? "solar");
  const [date, setDate] = useState<string>(initial?.date ?? "1992-03-22");
  const [hour, setHour] = useState<number>(initial?.hour ?? 8);
  const [gender, setGender] = useState<Gender>(initial?.gender ?? "女");
  const [cityName, setCityName] = useState<string>(initial?.cityName ?? "");

  if (!open) return null;

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;
    const city = CITY_PRESETS.find((c) => c.name === cityName);
    const hint: ParsedBirthHint = {
      date,
      calendar,
      hour,
      minute: 0,
      gender,
      hasTime: true,
      hasGender: true,
      ...(city ? { cityName: city.name, longitude: city.longitude, tzOffset: city.tzOffset } : {}),
    };
    const scLabel = SHICHEN_OPTIONS.find((s) => s.hour === hour)?.label.split(" ")[0] ?? `${hour}点`;
    const calText = calendar === "lunar" ? "农历" : "公历";
    const spoken = `${calText}${date} ${scLabel} ${gender}命${city ? `，${city.name}出生` : ""}`;
    onSubmit(hint, spoken);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleConfirm}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[420px] rounded-t-3xl sm:rounded-2xl border px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4 ${
          isInk
            ? "border-white/10 bg-[#141822] text-slate-100"
            : "border-[#E3DACB] bg-[#FCF9F3] text-[#2C2520]"
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-serif-cn text-[16px] font-bold">报一下生辰</h3>
            <p className="text-[12px] opacity-60 mt-0.5">只存在你本机，不上传任何账号</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 性别 + 历法 */}
        <div className="grid grid-cols-2 gap-2.5 text-[13px]">
          <div className="flex rounded-xl border border-stone-300/60 dark:border-white/10 p-1">
            {(["女", "男"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGender(g)}
                className={`flex-1 rounded-lg py-1.5 font-medium cursor-pointer transition ${
                  gender === g
                    ? isInk
                      ? "bg-[#EBC87D] text-[#0E1117]"
                      : "bg-[#9E2A2B] text-[#FCF9F3]"
                    : "opacity-65"
                }`}
              >
                {g}命
              </button>
            ))}
          </div>

          <div className="flex rounded-xl border border-stone-300/60 dark:border-white/10 p-1">
            {(
              [
                ["solar", "公历"],
                ["lunar", "农历"],
              ] as const
            ).map(([c, label]) => (
              <button
                key={c}
                type="button"
                onClick={() => setCalendar(c)}
                className={`flex-1 rounded-lg py-1.5 font-medium cursor-pointer transition ${
                  calendar === c
                    ? isInk
                      ? "bg-white/15 text-slate-100"
                      : "bg-[#EAE3D5] text-[#2C2520]"
                    : "opacity-65"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 出生日期 */}
        <label className="block space-y-1.5">
          <span className="text-[12px] opacity-70">出生日期</span>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={`w-full rounded-xl border px-3.5 py-2.5 text-[14px] outline-none ${
              isInk
                ? "border-white/12 bg-[#1A202D] text-slate-100"
                : "border-[#DFD7C8] bg-white text-[#2C2520]"
            }`}
          />
        </label>

        {/* 时辰 + 出生地（可选真太阳时） */}
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1.5">
            <span className="text-[12px] opacity-70">出生时辰</span>
            <select
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
              className={`w-full rounded-xl border px-3 py-2.5 text-[13.5px] outline-none ${
                isInk
                  ? "border-white/12 bg-[#1A202D] text-slate-100"
                  : "border-[#DFD7C8] bg-white text-[#2C2520]"
              }`}
            >
              {SHICHEN_OPTIONS.map((opt) => (
                <option key={opt.hour} value={opt.hour} className="text-stone-900">
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] opacity-70">出生城市（选填）</span>
            <select
              value={cityName}
              onChange={(e) => setCityName(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2.5 text-[13.5px] outline-none ${
                isInk
                  ? "border-white/12 bg-[#1A202D] text-slate-100"
                  : "border-[#DFD7C8] bg-white text-[#2C2520]"
              }`}
            >
              <option value="" className="text-stone-900">
                不按城市校准
              </option>
              {CITY_PRESETS.map((c) => (
                <option key={c.name} value={c.name} className="text-stone-900">
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="submit"
          className={`w-full rounded-2xl py-3 font-serif-cn text-[15px] font-bold tracking-wider cursor-pointer transition ${
            isInk ? "bg-[#EBC87D] text-[#0E1117]" : "bg-[#9E2A2B] text-[#FCF9F3]"
          }`}
        >
          报给大师起盘
        </button>
      </form>
    </div>
  );
}
