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
 * 极简「报生辰」底抽屉：绝不出现在首页，仅在大师询问生辰或侧栏修改资料时轻唤出。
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B141B]/50 backdrop-blur-[3px] sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleConfirm}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[420px] rounded-t-3xl sm:rounded-2xl border px-5 pt-4 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl space-y-4 ${
          isInk
            ? "border-white/10 bg-[#121A22] text-slate-100"
            : "border-[#DCE4EE] bg-white text-[#16202C]"
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-[16px] font-semibold">报一下生辰</h3>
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

        <div className="grid grid-cols-2 gap-2.5 text-[13px]">
          <div
            className={`flex rounded-xl border p-1 ${
              isInk ? "border-white/10 bg-[#0D1318]" : "border-[#DCE4EE] bg-[#F4F7FA]"
            }`}
          >
            {(["女", "男"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGender(g)}
                className={`flex-1 rounded-lg py-1.5 font-medium cursor-pointer transition ${
                  gender === g
                    ? isInk
                      ? "bg-[#56C2C7] text-[#0B141A]"
                      : "bg-[#147D83] text-white shadow-xs"
                    : "opacity-65"
                }`}
              >
                {g}命
              </button>
            ))}
          </div>

          <div
            className={`flex rounded-xl border p-1 ${
              isInk ? "border-white/10 bg-[#0D1318]" : "border-[#DCE4EE] bg-[#F4F7FA]"
            }`}
          >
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
                      ? "bg-white/12 text-slate-100"
                      : "bg-white text-[#16202C] shadow-xs"
                    : "opacity-65"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[12px] opacity-65">出生日期</span>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={`w-full rounded-xl border px-3.5 py-2.5 text-[14px] outline-none ${
              isInk
                ? "border-white/12 bg-[#17212B] text-slate-100 focus:border-[#56C2C7]"
                : "border-[#D6E0EB] bg-[#F9FBFD] text-[#16202C] focus:border-[#147D83]"
            }`}
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1.5">
            <span className="text-[12px] opacity-65">出生时辰</span>
            <select
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
              className={`w-full rounded-xl border px-3 py-2.5 text-[13.5px] outline-none ${
                isInk
                  ? "border-white/12 bg-[#17212B] text-slate-100"
                  : "border-[#D6E0EB] bg-[#F9FBFD] text-[#16202C]"
              }`}
            >
              {SHICHEN_OPTIONS.map((opt) => (
                <option key={opt.hour} value={opt.hour} className="text-slate-900">
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] opacity-65">出生城市（选填）</span>
            <select
              value={cityName}
              onChange={(e) => setCityName(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2.5 text-[13.5px] outline-none ${
                isInk
                  ? "border-white/12 bg-[#17212B] text-slate-100"
                  : "border-[#D6E0EB] bg-[#F9FBFD] text-[#16202C]"
              }`}
            >
              <option value="" className="text-slate-900">
                不按城市校准
              </option>
              {CITY_PRESETS.map((c) => (
                <option key={c.name} value={c.name} className="text-slate-900">
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="submit"
          className={`w-full rounded-xl py-3 font-display text-[15px] font-semibold tracking-wide cursor-pointer transition ${
            isInk
              ? "bg-[#56C2C7] text-[#0B141A] hover:bg-[#6BD0D5]"
              : "bg-gradient-to-b from-[#178E95] to-[#116D73] text-white shadow-[0_6px_18px_-6px_rgba(20,125,131,0.55)]"
          }`}
        >
          报给东方朔起盘
        </button>
      </form>
    </div>
  );
}
