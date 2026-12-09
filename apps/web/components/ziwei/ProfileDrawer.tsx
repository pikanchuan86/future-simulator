"use client";

import React, { useMemo, useState } from "react";
import { MapPin, Plus, Search, Settings2, Trash2, User, X } from "lucide-react";
import {
  CITY_PRESETS,
  SCHOOL_LIST,
  toTrueSolarTime,
  type AstrolabeTheme,
  type CalendarType,
  type Gender,
  type SavedZiweiProfile,
  type SchoolConfig,
  type SchoolId,
} from "@/lib/ziwei";

type Props = {
  open: boolean;
  initialTab?: "profiles" | "editor" | "school";
  profiles: SavedZiweiProfile[];
  activeProfileId: string;
  schoolConfig: SchoolConfig;
  theme: AstrolabeTheme;
  onClose: () => void;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (profile: SavedZiweiProfile) => void;
  onDeleteProfile: (id: string) => void;
  onChangeSchool: (cfg: SchoolConfig) => void;
};

const TAGS: SavedZiweiProfile["tag"][] = ["本人", "家人", "伴侣", "合伙", "案例"];

function blankDraft(): Omit<SavedZiweiProfile, "id" | "createdAt" | "updatedAt"> {
  return {
    name: "",
    tag: "本人",
    calendar: "solar",
    date: "1995-05-20",
    isLeapMonth: false,
    hour: 10,
    minute: 30,
    gender: "男",
    useTrueSolarTime: true,
    cityName: "北京",
    longitude: 116.4074,
    tzOffset: 8,
    notes: "",
  };
}

export function ProfileDrawer({
  open,
  initialTab = "profiles",
  profiles,
  activeProfileId,
  schoolConfig,
  theme,
  onClose,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
  onChangeSchool,
}: Props) {
  const isInk = theme === "ink";
  const [tab, setTab] = useState<"profiles" | "editor" | "school">(initialTab);
  const [search, setSearch] = useState("");
  const [citySearch, setCitySearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<SavedZiweiProfile, "id" | "createdAt" | "updatedAt">>(
    blankDraft(),
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.tag.includes(q) ||
        p.date.includes(q) ||
        (p.cityName ?? "").includes(q),
    );
  }, [profiles, search]);

  const filteredCities = useMemo(() => {
    const q = citySearch.trim();
    if (!q) return CITY_PRESETS.slice(0, 12);
    return CITY_PRESETS.filter((c) => c.name.includes(q) || c.province.includes(q)).slice(0, 12);
  }, [citySearch]);

  const solarPreview = useMemo(() => {
    if (draft.calendar !== "solar" || !draft.useTrueSolarTime || typeof draft.longitude !== "number") {
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return null;
    return toTrueSolarTime(draft.date, draft.hour, draft.minute, draft.longitude, draft.tzOffset ?? 8);
  }, [draft]);

  if (!open) return null;

  const startNew = () => {
    setEditingId(null);
    setDraft(blankDraft());
    setTab("editor");
  };

  const startEdit = (p: SavedZiweiProfile) => {
    setEditingId(p.id);
    setDraft({
      name: p.name,
      tag: p.tag,
      calendar: p.calendar,
      date: p.date,
      isLeapMonth: Boolean(p.isLeapMonth),
      hour: p.hour,
      minute: p.minute ?? 0,
      gender: p.gender,
      useTrueSolarTime: p.useTrueSolarTime,
      cityName: p.cityName ?? "北京",
      longitude: p.longitude ?? 116.4074,
      tzOffset: p.tzOffset ?? 8,
      notes: p.notes ?? "",
    });
    setTab("editor");
  };

  const submitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const existing = editingId ? profiles.find((x) => x.id === editingId) : null;
    const saved: SavedZiweiProfile = {
      ...draft,
      name: draft.name.trim() || `${draft.date} ${draft.gender}命`,
      id: existing?.id ?? `chart-${Date.now().toString(36)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    onSaveProfile(saved);
    onSelectProfile(saved.id);
    setTab("profiles");
    onClose();
  };

  const panelCls = isInk
    ? "bg-[#151820] border-[#2a303d] text-slate-100"
    : "bg-[#fffdf9] border-[#dfd5c3] text-stone-900";
  const inputCls = isInk
    ? "bg-[#0f1117] border-[#2a303d] text-slate-100 placeholder:text-slate-500"
    : "bg-white border-stone-300 text-stone-900 placeholder:text-stone-400";

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`relative flex h-full w-full max-w-md flex-col border-l shadow-2xl ${panelCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`flex items-center justify-between border-b px-4 py-3 ${isInk ? "border-white/10" : "border-stone-200"}`}>
          <div className="flex items-center gap-1">
            {(
              [
                ["profiles", "命盘档案"],
                ["editor", editingId ? "编辑命盘" : "新建排盘"],
                ["school", "流派规则"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer transition ${
                  tab === id
                    ? isInk
                      ? "bg-amber-400 text-slate-950 font-semibold"
                      : "bg-[#8b2635] text-white font-semibold"
                    : isInk
                      ? "text-slate-300 hover:bg-white/10"
                      : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭抽屉"
            className={`rounded-lg p-1.5 cursor-pointer ${isInk ? "hover:bg-white/10" : "hover:bg-stone-100"}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === "profiles" && (
            <>
              <div className="flex items-center gap-2">
                <div className={`flex flex-1 items-center gap-2 rounded-xl border px-3 py-2 text-xs ${inputCls}`}>
                  <Search className="w-3.5 h-3.5 opacity-60" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="搜姓名、标签、出生日期或城市…"
                    className="w-full bg-transparent outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={startNew}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
                    isInk ? "bg-amber-400 text-slate-950" : "bg-[#8b2635] text-white"
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  新建
                </button>
              </div>

              <div className="space-y-2">
                {filteredProfiles.map((p) => {
                  const isActive = p.id === activeProfileId;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-3 transition ${
                        isActive
                          ? isInk
                            ? "border-amber-400/70 bg-amber-400/10"
                            : "border-[#8b2635] bg-[#fff8eb]"
                          : isInk
                            ? "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                            : "border-stone-200 bg-white hover:bg-stone-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProfile(p.id);
                            onClose();
                          }}
                          className="flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <User className="w-3.5 h-3.5 opacity-60" />
                            <span className="text-sm font-semibold">{p.name}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] ${
                                isInk ? "bg-white/10 text-slate-300" : "bg-stone-100 text-stone-600"
                              }`}
                            >
                              {p.tag}
                            </span>
                            <span className="text-xs opacity-70">{p.gender}</span>
                          </div>
                          <div className="mt-1 text-xs opacity-75 font-mono">
                            {p.calendar === "lunar" ? "农历" : "公历"} {p.date}{" "}
                            {String(p.hour).padStart(2, "0")}:{String(p.minute ?? 0).padStart(2, "0")}
                            {p.useTrueSolarTime && p.cityName ? ` · ${p.cityName}(真太阳时)` : ""}
                          </div>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(p)}
                            className={`rounded-lg px-2 py-1 text-[11px] cursor-pointer ${
                              isInk ? "hover:bg-white/10 text-slate-300" : "hover:bg-stone-100 text-stone-600"
                            }`}
                          >
                            编辑
                          </button>
                          {profiles.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteProfile(p.id)}
                              aria-label="删除命盘"
                              className="rounded-lg p-1 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === "editor" && (
            <form onSubmit={submitDraft} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="opacity-75">命盘名称</span>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="例如：我的本命盘 / 张三"
                    className={`w-full rounded-xl border px-3 py-2 outline-none ${inputCls}`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="opacity-75">分组</span>
                  <select
                    value={draft.tag}
                    onChange={(e) =>
                      setDraft({ ...draft, tag: e.target.value as SavedZiweiProfile["tag"] })
                    }
                    className={`w-full rounded-xl border px-2 py-2 outline-none ${inputCls}`}
                  >
                    {TAGS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="opacity-75">历法</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ["solar", "公历"],
                        ["lunar", "农历"],
                      ] as [CalendarType, string][]
                    ).map(([cal, label]) => (
                      <button
                        key={cal}
                        type="button"
                        onClick={() => setDraft({ ...draft, calendar: cal })}
                        className={`rounded-xl border py-2 font-medium cursor-pointer ${
                          draft.calendar === cal
                            ? isInk
                              ? "border-amber-400 bg-amber-400/15 text-amber-300"
                              : "border-[#8b2635] bg-[#8b2635]/10 text-[#8b2635]"
                            : isInk
                              ? "border-white/10"
                              : "border-stone-300"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="opacity-75">性别</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(["男", "女"] as Gender[]).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setDraft({ ...draft, gender: g })}
                        className={`rounded-xl border py-2 font-medium cursor-pointer ${
                          draft.gender === g
                            ? isInk
                              ? "border-amber-400 bg-amber-400/15 text-amber-300"
                              : "border-[#8b2635] bg-[#8b2635]/10 text-[#8b2635]"
                            : isInk
                              ? "border-white/10"
                              : "border-stone-300"
                        }`}
                      >
                        {g}命
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className="opacity-75">
                    {draft.calendar === "lunar" ? "农历日期 (YYYY-MM-DD)" : "公历出生日期"}
                  </span>
                  <input
                    type={draft.calendar === "solar" ? "date" : "text"}
                    required
                    value={draft.date}
                    onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                    placeholder="1990-06-26"
                    className={`w-full rounded-xl border px-3 py-2 font-mono outline-none ${inputCls}`}
                  />
                </label>

                <div className="space-y-1">
                  <span className="opacity-75">出生时分</span>
                  <div className="flex gap-1">
                    <select
                      aria-label="小时"
                      value={draft.hour}
                      onChange={(e) => setDraft({ ...draft, hour: Number(e.target.value) })}
                      className={`w-1/2 rounded-xl border px-1.5 py-2 font-mono outline-none ${inputCls}`}
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, "0")}时
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="分钟"
                      value={draft.minute}
                      onChange={(e) => setDraft({ ...draft, minute: Number(e.target.value) })}
                      className={`w-1/2 rounded-xl border px-1.5 py-2 font-mono outline-none ${inputCls}`}
                    >
                      {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => (
                        <option key={m} value={m}>
                          {String(m).padStart(2, "0")}分
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {draft.calendar === "lunar" && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.isLeapMonth)}
                    onChange={(e) => setDraft({ ...draft, isLeapMonth: e.target.checked })}
                  />
                  <span>该农历月份为闰月</span>
                </label>
              )}

              {/* 真太阳时换算 */}
              {draft.calendar === "solar" && (
                <div
                  className={`rounded-xl border p-3 space-y-2 ${
                    isInk ? "border-white/10 bg-white/[0.02]" : "border-stone-200 bg-stone-50/70"
                  }`}
                >
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <MapPin className="w-3.5 h-3.5" />
                      启用真太阳时换算（推荐）
                    </span>
                    <input
                      type="checkbox"
                      checked={draft.useTrueSolarTime}
                      onChange={(e) => setDraft({ ...draft, useTrueSolarTime: e.target.checked })}
                    />
                  </label>

                  {draft.useTrueSolarTime && (
                    <>
                      <input
                        type="text"
                        value={citySearch}
                        onChange={(e) => setCitySearch(e.target.value)}
                        placeholder="搜索出生城市（如 成都 / 上海 / 乌鲁木齐）…"
                        className={`w-full rounded-lg border px-2.5 py-1.5 outline-none ${inputCls}`}
                      />
                      <div className="flex flex-wrap gap-1">
                        {filteredCities.map((c) => {
                          const selected = draft.cityName === c.name;
                          return (
                            <button
                              key={c.name}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  cityName: c.name,
                                  longitude: c.longitude,
                                  tzOffset: c.tzOffset,
                                })
                              }
                              className={`rounded-md px-2 py-0.5 text-[11px] cursor-pointer transition ${
                                selected
                                  ? isInk
                                    ? "bg-amber-400 text-slate-950 font-semibold"
                                    : "bg-[#8b2635] text-white font-semibold"
                                  : isInk
                                    ? "bg-white/10 text-slate-300 hover:bg-white/15"
                                    : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-100"
                              }`}
                            >
                              {c.name}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <label className="space-y-0.5">
                          <span className="opacity-70 text-[10.5px]">经度（东经为正）</span>
                          <input
                            type="number"
                            step="0.01"
                            value={draft.longitude ?? 116.41}
                            onChange={(e) =>
                              setDraft({ ...draft, longitude: Number(e.target.value), cityName: "自定义经度" })
                            }
                            className={`w-full rounded-lg border px-2 py-1 font-mono outline-none ${inputCls}`}
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="opacity-70 text-[10.5px]">标准时区 (UTC+)</span>
                          <input
                            type="number"
                            step="1"
                            value={draft.tzOffset ?? 8}
                            onChange={(e) => setDraft({ ...draft, tzOffset: Number(e.target.value) })}
                            className={`w-full rounded-lg border px-2 py-1 font-mono outline-none ${inputCls}`}
                          />
                        </label>
                      </div>

                      {solarPreview && (
                        <div className={`text-[11px] font-mono ${isInk ? "text-emerald-400" : "text-emerald-700"}`}>
                          修正后真太阳时：{solarPreview.solarDate} {solarPreview.formattedTime}（经度{" "}
                          {solarPreview.longitudeOffsetMin >= 0 ? "+" : ""}
                          {solarPreview.longitudeOffsetMin}分，均时差{" "}
                          {solarPreview.eotMin >= 0 ? "+" : ""}
                          {solarPreview.eotMin}分）
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <button
                type="submit"
                className={`w-full rounded-xl py-2.5 text-sm font-semibold cursor-pointer ${
                  isInk ? "bg-amber-400 text-slate-950" : "bg-[#8b2635] text-white"
                }`}
              >
                {editingId ? "保存并重排命盘" : "立即排盘并保存"}
              </button>
            </form>
          )}

          {tab === "school" && (
            <div className="space-y-4 text-xs">
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Settings2 className="w-3.5 h-3.5" />
                  安星与四化流派
                </div>
                {SCHOOL_LIST.map((s) => {
                  const active = schoolConfig.school === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onChangeSchool({ ...schoolConfig, school: s.id as SchoolId })}
                      className={`w-full rounded-xl border p-3 text-left cursor-pointer transition ${
                        active
                          ? isInk
                            ? "border-amber-400 bg-amber-400/10"
                            : "border-[#8b2635] bg-[#fff8eb]"
                          : isInk
                            ? "border-white/10 hover:bg-white/5"
                            : "border-stone-200 hover:bg-stone-50"
                      }`}
                    >
                      <div className="font-semibold text-sm">{s.name}</div>
                      <div className="mt-0.5 opacity-75 leading-relaxed">{s.description}</div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-white/10">
                <div className="font-semibold">历法边界规则</div>
                <label className="flex items-center justify-between gap-2">
                  <span>年干支分界</span>
                  <select
                    value={schoolConfig.yearDivide}
                    onChange={(e) =>
                      onChangeSchool({
                        ...schoolConfig,
                        yearDivide: e.target.value as SchoolConfig["yearDivide"],
                      })
                    }
                    className={`rounded-lg border px-2 py-1 ${inputCls}`}
                  >
                    <option value="normal">正月初一换年（主流）</option>
                    <option value="exact">立春换年</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-2">
                  <span>流年分界</span>
                  <select
                    value={schoolConfig.horoscopeDivide}
                    onChange={(e) =>
                      onChangeSchool({
                        ...schoolConfig,
                        horoscopeDivide: e.target.value as SchoolConfig["horoscopeDivide"],
                      })
                    }
                    className={`rounded-lg border px-2 py-1 ${inputCls}`}
                  >
                    <option value="normal">正月初一换流年</option>
                    <option value="exact">立春换流年</option>
                  </select>
                </label>

                <label className="flex items-center justify-between gap-2">
                  <span>晚子时 (23:00-24:00)</span>
                  <select
                    value={schoolConfig.dayDivide}
                    onChange={(e) =>
                      onChangeSchool({
                        ...schoolConfig,
                        dayDivide: e.target.value as SchoolConfig["dayDivide"],
                      })
                    }
                    className={`rounded-lg border px-2 py-1 ${inputCls}`}
                  >
                    <option value="forward">算次日（主流）</option>
                    <option value="current">算当日</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
