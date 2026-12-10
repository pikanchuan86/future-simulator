"use client";

import React, { useState } from "react";
import { CITY_PRESETS, type Gender, type ParsedBirthHint } from "@/lib/ziwei";
import { GlassTabs } from "@/components/liquid-glass";
import { GlassDateReel } from "@/components/liquid-glass/glass-date-reel";
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from "@/components/liquid-glass/glass-dialog";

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

const GENDER_TABS = [
  { value: "女" as const, label: "女命" },
  { value: "男" as const, label: "男命" },
];

const CALENDAR_TABS = [
  { value: "solar" as const, label: "公历" },
  { value: "lunar" as const, label: "农历" },
];

/**
 * 极简液态玻璃「报生辰」弹层：绝不出现在首页，仅在大师询问生辰或侧栏修改资料时轻唤出。
 */
export function QuickBirthSheet({ open, isInk, initial, onClose, onSubmit }: Props) {
  const [calendar, setCalendar] = useState<"solar" | "lunar">(initial?.calendar ?? "solar");
  const [date, setDate] = useState<string>(initial?.date ?? "1992-03-22");
  const [hour, setHour] = useState<number>(initial?.hour ?? 8);
  const [gender, setGender] = useState<Gender>(initial?.gender ?? "女");
  const [cityName, setCityName] = useState<string>(initial?.cityName ?? "");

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
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <GlassDialogContent
        dim={isInk ? 0.45 : 0.28}
        tint={isInk ? 0.64 : 0.72}
        blur={12}
        className="w-[min(26.5rem,calc(100%-1.5rem))] gap-3.5"
      >
        <GlassDialogTitle className="font-display text-[17px] font-semibold tracking-tight">
          报一下生辰
        </GlassDialogTitle>
        <GlassDialogDescription className="text-[12.5px]">
          只存在你本机，不上传任何账号
        </GlassDialogDescription>

        <form onSubmit={handleConfirm} className="min-h-0 overflow-y-auto space-y-3.5 pt-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <GlassTabs
              aria-label="命造性别"
              size="sm"
              value={gender}
              onValueChange={setGender}
              options={GENDER_TABS}
              highlightClassName={isInk ? "bg-[#1C333B]" : "bg-white shadow-xs"}
            />
            <GlassTabs
              aria-label="历法选择"
              size="sm"
              value={calendar}
              onValueChange={setCalendar}
              options={CALENDAR_TABS}
              highlightClassName={isInk ? "bg-[#1C333B]" : "bg-white shadow-xs"}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 text-[12px] opacity-70">
              <span>出生日期（滑动滚轮）</span>
              <span className="font-mono text-[11.5px] opacity-85">{date}</span>
            </div>
            <div
              className={`flex items-center justify-center rounded-2xl border py-1 ${
                isInk
                  ? "border-white/10 bg-black/25"
                  : "border-black/[0.06] bg-white/45"
              }`}
            >
              <GlassDateReel
                mode="date"
                locale="zh-CN"
                min="1930-01-01"
                max="2026-12-31"
                value={date}
                onValueChange={(next) => {
                  if (next) setDate(next);
                }}
                aria-label="出生日期"
                className="mx-auto"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[12px] opacity-70 px-0.5">出生时辰</span>
              <select
                value={hour}
                onChange={(e) => setHour(Number(e.target.value))}
                className={`w-full rounded-2xl border px-3 py-2.5 text-[13px] outline-none transition ${
                  isInk
                    ? "border-white/12 bg-black/30 text-slate-100 focus:border-[#56C2C7]"
                    : "border-black/[0.08] bg-white/70 text-[#16202C] focus:border-[#147D83]"
                }`}
              >
                {SHICHEN_OPTIONS.map((opt) => (
                  <option key={opt.hour} value={opt.hour} className="text-slate-900">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[12px] opacity-70 px-0.5">出生城市（选填）</span>
              <select
                value={cityName}
                onChange={(e) => setCityName(e.target.value)}
                className={`w-full rounded-2xl border px-3 py-2.5 text-[13px] outline-none transition ${
                  isInk
                    ? "border-white/12 bg-black/30 text-slate-100 focus:border-[#56C2C7]"
                    : "border-black/[0.08] bg-white/70 text-[#16202C] focus:border-[#147D83]"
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

          <GlassDialogFooter>
            <GlassDialogClose variant="quiet" onClick={onClose}>
              取消
            </GlassDialogClose>
            <GlassDialogClose
              type="submit"
              variant="solid"
              className={
                isInk
                  ? "!bg-[#56C2C7] !text-[#0B141A] hover:!brightness-105"
                  : "!bg-[#147D83] !text-white hover:!brightness-105"
              }
            >
              报给刘伯温起盘
            </GlassDialogClose>
          </GlassDialogFooter>
        </form>
      </GlassDialogContent>
    </GlassDialog>
  );
}
