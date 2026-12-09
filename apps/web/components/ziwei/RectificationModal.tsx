"use client";

import React, { useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Clock, Plus, Sparkles, Square, Trash2, X } from "lucide-react";
import {
  LIFE_EVENT_CATEGORIES,
  buildRectificationAiPrompt,
  hourToTimeIndex,
  runRectification,
  type AstrolabeTheme,
  type LifeEventCategory,
  type LifeEventItem,
  type RectificationCandidate,
  type SavedZiweiProfile,
  type SchoolConfig,
} from "@/lib/ziwei";

type Props = {
  open: boolean;
  profile: SavedZiweiProfile;
  schoolConfig: SchoolConfig;
  theme: AstrolabeTheme;
  onClose: () => void;
  onApplyHour: (hour: number, minute: number) => void;
};

export function RectificationModal({
  open,
  profile,
  schoolConfig,
  theme,
  onClose,
  onApplyHour,
}: Props) {
  const isInk = theme === "ink";
  const birthYear = Number(profile.date.split("-")[0]) || 1990;
  const [scope, setScope] = useState<"nearby" | "all">("nearby");
  const [events, setEvents] = useState<LifeEventItem[]>(() => [
    { id: "e1", year: Math.min(2025, birthYear + 26), category: "career", note: "工作或事业重要变动" },
    { id: "e2", year: Math.min(2026, birthYear + 29), category: "love", note: "重要感情进展" },
  ]);
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const candidates: RectificationCandidate[] = useMemo(() => {
    if (!open || events.length === 0) return [];
    const baseInput = { ...profile, schoolConfig };
    if (scope === "all") return runRectification(baseInput, events);
    const curTi = hourToTimeIndex(profile.hour);
    const nearby: number[] = [];
    for (let d = -2; d <= 2; d++) {
      const idx = (curTi + d + 13) % 13;
      if (!nearby.includes(idx)) nearby.push(idx);
    }
    return runRectification(baseInput, events, nearby);
  }, [open, profile, schoolConfig, events, scope]);

  if (!open) return null;

  const addEvent = () => {
    setEvents((prev) => [
      ...prev,
      { id: `e-${Date.now().toString(36)}`, year: 2024, category: "wealth", note: "" },
    ]);
  };

  const updateEvent = (id: string, patch: Partial<LifeEventItem>) => {
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const removeEvent = (id: string) => {
    setEvents((prev) => (prev.length > 1 ? prev.filter((e) => e.id !== id) : prev));
  };

  const stopAi = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAiLoading(false);
  };

  const runAiReview = async () => {
    if (aiLoading || candidates.length === 0) return;
    setAiAnswer("");
    setAiError("");
    setAiLoading(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const prompt = buildRectificationAiPrompt(
        { ...profile, schoolConfig },
        events,
        candidates.slice(0, 3),
      );
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          lang: "zh",
          ziweiMode: true,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok || !res.body) {
        setAiError("AI 定盘复核请求失败，请稍后重试。");
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let acc = "";
      const apply = (line: string) => {
        const s = line.trim();
        if (!s) return;
        try {
          const obj = JSON.parse(s) as { type?: string; text?: string };
          if (obj.type === "text" && obj.text) {
            acc += obj.text;
            setAiAnswer(acc);
          } else if (obj.type === "text_replace") {
            acc = obj.text ?? "";
            setAiAnswer(acc);
          } else if (obj.type === "error") {
            setAiError(obj.text || "复核中断");
          }
        } catch {
          // ignore
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) apply(l);
      }
      if (buf.trim()) apply(buf);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setAiError("无法连接本机断盘引擎。");
      }
    } finally {
      abortRef.current = null;
      setAiLoading(false);
    }
  };

  const maxScore = Math.max(1, candidates[0]?.totalScore ?? 1);
  const panelCls = isInk
    ? "bg-[#151820] border-[#2a303d] text-slate-100"
    : "bg-[#fffdf9] border-[#dfd5c3] text-stone-900";
  const inputCls = isInk
    ? "bg-[#0f1117] border-[#2a303d] text-slate-100"
    : "bg-white border-stone-300 text-stone-900";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[92dvh] w-full max-w-4xl flex-col rounded-2xl border shadow-2xl overflow-hidden ${panelCls}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between border-b px-4 py-3 ${
            isInk ? "border-white/10" : "border-stone-200"
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-sm font-bold">过往大事定盘校时 · {profile.name}</h2>
              <p className="text-[11px] opacity-70">
                输入 2–4 件已发生的真实年份大事，离线确定性校验候选时辰的流年四化与叠宫引动
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭定盘窗口"
            className={`rounded-lg p-1.5 cursor-pointer ${isInk ? "hover:bg-white/10" : "hover:bg-stone-100"}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* 过往事件输入区 */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">1. 已发生的人生大事节点</span>
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg border border-stone-300 dark:border-white/15 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setScope("nearby")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      scope === "nearby"
                        ? isInk
                          ? "bg-amber-400 text-slate-950 font-semibold"
                          : "bg-[#8b2635] text-white font-semibold"
                        : "opacity-70"
                    }`}
                  >
                    相邻 5 时辰
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope("all")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      scope === "all"
                        ? isInk
                          ? "bg-amber-400 text-slate-950 font-semibold"
                          : "bg-[#8b2635] text-white font-semibold"
                        : "opacity-70"
                    }`}
                  >
                    全天 13 时辰
                  </button>
                </div>
                <button
                  type="button"
                  onClick={addEvent}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    isInk ? "border-white/15 hover:bg-white/10" : "border-stone-300 hover:bg-stone-100"
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  加一件大事
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {events.map((ev) => (
                <div key={ev.id} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <input
                    type="number"
                    min={1920}
                    max={2035}
                    value={ev.year}
                    onChange={(e) => updateEvent(ev.id, { year: Number(e.target.value) })}
                    className={`w-20 rounded-lg border px-2 py-1.5 font-mono outline-none ${inputCls}`}
                  />
                  <select
                    value={ev.category}
                    onChange={(e) =>
                      updateEvent(ev.id, { category: e.target.value as LifeEventCategory })
                    }
                    className={`rounded-lg border px-2 py-1.5 outline-none ${inputCls}`}
                  >
                    {LIFE_EVENT_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={ev.note ?? ""}
                    onChange={(e) => updateEvent(ev.id, { note: e.target.value })}
                    placeholder="备注（可选，如：跳槽涨薪 / 结婚）"
                    className={`flex-1 min-w-[140px] rounded-lg border px-2.5 py-1.5 outline-none ${inputCls}`}
                  />
                  {events.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeEvent(ev.id)}
                      aria-label="删除事件"
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 候选时辰打分排序表 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                2. 确定性流年引动匹配排行（共 {candidates.length} 个候选时辰）
              </span>
              {aiLoading ? (
                <button
                  type="button"
                  onClick={stopAi}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <Square className="w-3 h-3" />
                  停止复核
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void runAiReview()}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    isInk ? "bg-amber-400 text-slate-950" : "bg-[#8b2635] text-white"
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  AI 复核前 3 名并给反问校验题
                </button>
              )}
            </div>

            <div className="space-y-2">
              {candidates.slice(0, 6).map((c, idx) => {
                const isCurrent = hourToTimeIndex(profile.hour) === c.timeIndex;
                const pct = Math.round((c.totalScore / maxScore) * 100);
                return (
                  <div
                    key={c.timeIndex}
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      idx === 0
                        ? isInk
                          ? "border-amber-400/60 bg-amber-400/10"
                          : "border-[#8b2635]/50 bg-[#fff8eb]"
                        : isInk
                          ? "border-white/10 bg-white/[0.02]"
                          : "border-stone-200 bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">
                          #{idx + 1} {c.label}
                        </span>
                        <span className="font-mono opacity-65">{c.range}</span>
                        <span className="rounded bg-stone-200/70 dark:bg-white/10 px-1.5 py-0.5 text-[10.5px]">
                          {c.fiveElements} · 命宫 {c.mingPalaceSummary}
                        </span>
                        {isCurrent && (
                          <span className="rounded bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold">
                            当前时辰
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                          {c.totalScore} 分
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onApplyHour(c.hour, c.minute);
                            onClose();
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                            isInk
                              ? "border-amber-400/50 text-amber-300 hover:bg-amber-400/15"
                              : "border-[#8b2635]/50 text-[#8b2635] hover:bg-[#8b2635]/10"
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          采用此时辰
                        </button>
                      </div>
                    </div>

                    {/* 直观进度条 */}
                    <div className="h-1.5 w-full rounded-full bg-stone-200/70 dark:bg-white/10 overflow-hidden">
                      <div
                        className={isInk ? "h-full bg-amber-400" : "h-full bg-[#8b2635]"}
                        style={{ width: `${Math.max(8, pct)}%` }}
                      />
                    </div>

                    {/* 每件大事命中依据 */}
                    <div className="space-y-0.5 text-[11px] opacity-85">
                      {c.hits.map((h) => (
                        <div key={h.eventId}>
                          <span className="font-mono font-semibold mr-1">{h.year}年:</span>
                          {h.reasons.length ? h.reasons.join("；") : "该年未见强直接引动"}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* AI 深度复核区 */}
          {(aiAnswer || aiError || aiLoading) && (
            <div
              className={`rounded-xl border p-3.5 space-y-2 ${
                isInk ? "border-amber-400/30 bg-[#101319]" : "border-[#dfd5c3] bg-[#faf6ee]"
              }`}
            >
              <div className="font-semibold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                本机 Qwen4 综合定盘复核与反问校对
              </div>
              {aiLoading && !aiAnswer && <div className="opacity-70 animate-pulse">正在逐盘比对前 3 名候选时辰…</div>}
              {aiError && <div className="text-rose-500">{aiError}</div>}
              {aiAnswer && (
                <div className={`prose prose-sm max-w-none text-[13px] ${isInk ? "prose-invert" : ""}`}>
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiAnswer}</ReactMarkdown>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
