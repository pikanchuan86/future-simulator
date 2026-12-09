"use client";

import React, { useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowRight, Sparkles, Square, Users, X } from "lucide-react";
import {
  SYNASTRY_RELATIONS,
  buildSynastryAiPrompt,
  computeFullZiwei,
  computeSynastry,
  type AstrolabeTheme,
  type Gender,
  type MutagenType,
  type SavedZiweiProfile,
  type SchoolConfig,
  type SynastryRelation,
} from "@/lib/ziwei";

type Props = {
  open: boolean;
  profiles: SavedZiweiProfile[];
  activeProfileId: string;
  schoolConfig: SchoolConfig;
  theme: AstrolabeTheme;
  onClose: () => void;
};

const MUT_BADGE: Record<MutagenType, string> = {
  禄: "bg-emerald-600 text-white",
  权: "bg-red-600 text-white",
  科: "bg-blue-600 text-white",
  忌: "bg-purple-600 text-white",
};

export function SynastryModal({
  open,
  profiles,
  activeProfileId,
  schoolConfig,
  theme,
  onClose,
}: Props) {
  const isInk = theme === "ink";
  const [profileAId, setProfileAId] = useState(activeProfileId);
  const [profileBId, setProfileBId] = useState<string>(() => {
    const other = profiles.find((p) => p.id !== activeProfileId);
    return other ? other.id : "__custom__";
  });
  const [customB, setCustomB] = useState({
    name: "对方命盘",
    date: "1992-03-22",
    hour: 10,
    gender: "女" as Gender,
  });
  const [relation, setRelation] = useState<SynastryRelation>("couple");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const computed = useMemo(() => {
    if (!open) return null;
    const pA = profiles.find((p) => p.id === profileAId) ?? profiles[0];
    const pB =
      profileBId === "__custom__"
        ? {
            name: customB.name || "对方命盘",
            calendar: "solar" as const,
            date: customB.date,
            hour: customB.hour,
            minute: 0,
            gender: customB.gender,
            useTrueSolarTime: false,
            schoolConfig,
          }
        : profiles.find((p) => p.id === profileBId) ?? profiles[0];

    try {
      const chartA = computeFullZiwei({ ...pA, schoolConfig });
      const chartB = computeFullZiwei({ ...pB, schoolConfig });
      const report = computeSynastry(chartA, chartB, relation);
      return { chartA, chartB, report, error: "" };
    } catch (e) {
      return {
        chartA: null,
        chartB: null,
        report: null,
        error: e instanceof Error ? e.message : "合盘参数有误，请检查出生日期。",
      };
    }
  }, [open, profiles, profileAId, profileBId, customB, schoolConfig, relation]);

  if (!open) return null;

  const stopAi = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setAiLoading(false);
  };

  const runAiSynastry = async () => {
    if (!computed?.chartA || !computed.chartB || !computed.report || aiLoading) return;
    setAiAnswer("");
    setAiError("");
    setAiLoading(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const prompt = buildSynastryAiPrompt(computed.chartA, computed.chartB, computed.report);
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
        setAiError("双盘 AI 推演请求失败。");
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
            setAiError(obj.text || "推演中断");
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
            <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-sm font-bold">双盘合盘 · 双向飞星四化矩阵</h2>
              <p className="text-[11px] opacity-70">
                1 秒算出双方宫干飞四化入宫与 12 地支叠合，告别肉眼来回切盘手算
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭合盘窗口"
            className={`rounded-lg p-1.5 cursor-pointer ${isInk ? "hover:bg-white/10" : "hover:bg-stone-100"}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* 双方选择 + 关系类型 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="opacity-70">命盘 A</span>
              <select
                value={profileAId}
                onChange={(e) => setProfileAId(e.target.value)}
                className={`w-full rounded-xl border px-2.5 py-2 outline-none ${inputCls}`}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.date})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="opacity-70">命盘 B</span>
              <select
                value={profileBId}
                onChange={(e) => setProfileBId(e.target.value)}
                className={`w-full rounded-xl border px-2.5 py-2 outline-none ${inputCls}`}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.date})
                  </option>
                ))}
                <option value="__custom__">+ 临时输入对方生辰</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="opacity-70">合盘场景</span>
              <select
                value={relation}
                onChange={(e) => setRelation(e.target.value as SynastryRelation)}
                className={`w-full rounded-xl border px-2.5 py-2 outline-none ${inputCls}`}
              >
                {SYNASTRY_RELATIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {profileBId === "__custom__" && (
            <div
              className={`grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border p-2.5 ${
                isInk ? "border-white/10 bg-white/[0.02]" : "border-stone-200 bg-stone-50"
              }`}
            >
              <input
                type="text"
                value={customB.name}
                onChange={(e) => setCustomB({ ...customB, name: e.target.value })}
                placeholder="对方称呼"
                className={`rounded-lg border px-2 py-1.5 outline-none ${inputCls}`}
              />
              <input
                type="date"
                value={customB.date}
                onChange={(e) => setCustomB({ ...customB, date: e.target.value })}
                className={`rounded-lg border px-2 py-1.5 font-mono outline-none ${inputCls}`}
              />
              <select
                value={customB.hour}
                onChange={(e) => setCustomB({ ...customB, hour: Number(e.target.value) })}
                className={`rounded-lg border px-2 py-1.5 font-mono outline-none ${inputCls}`}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
              <select
                value={customB.gender}
                onChange={(e) => setCustomB({ ...customB, gender: e.target.value as Gender })}
                className={`rounded-lg border px-2 py-1.5 outline-none ${inputCls}`}
              >
                <option value="女">女命</option>
                <option value="男">男命</option>
              </select>
            </div>
          )}

          {computed?.error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-rose-500">
              {computed.error}
            </div>
          )}

          {computed?.report && (
            <>
              {/* 一句话关键互动摘要胶囊 */}
              <div className="flex flex-wrap gap-1.5">
                {computed.report.summaryTags.map((tag) => (
                  <span
                    key={tag}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                      isInk ? "bg-amber-400/15 text-amber-200" : "bg-[#f7f2e8] text-[#8b2635]"
                    }`}
                  >
                    {tag}
                  </span>
                ))}
              </div>

              {/* 双向飞星四化矩阵 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  {
                    title: `${computed.report.aName} → ${computed.report.bName}（A 对 B 的影响）`,
                    hits: computed.report.aToB,
                  },
                  {
                    title: `${computed.report.bName} → ${computed.report.aName}（B 对 A 的影响）`,
                    hits: computed.report.bToA,
                  },
                ].map((side) => (
                  <div
                    key={side.title}
                    className={`rounded-xl border p-3 space-y-2 ${
                      isInk ? "border-white/10 bg-white/[0.02]" : "border-stone-200 bg-white"
                    }`}
                  >
                    <div className="font-semibold">{side.title}</div>
                    <div className="space-y-1.5">
                      {side.hits.map((h, i) => (
                        <div key={`${h.fromPalaceName}-${h.mutagen}-${i}`} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="opacity-75">
                              {h.fromPalaceName}[{h.fromStem}]
                            </span>
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${MUT_BADGE[h.mutagen]}`}>
                              化{h.mutagen}
                            </span>
                            <span className="font-medium">{h.star}</span>
                          </div>
                          <div className="inline-flex items-center gap-1 font-semibold">
                            <ArrowRight className="w-3 h-3 opacity-50" />
                            <span>{h.toPalaceName}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* AI 深度合盘推演按钮 + 输出 */}
              <div className="flex items-center justify-between">
                <span className="font-semibold">本机 Qwen4 合盘深度解读</span>
                {aiLoading ? (
                  <button
                    type="button"
                    onClick={stopAi}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    停止推演
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runAiSynastry()}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      isInk ? "bg-amber-400 text-slate-950" : "bg-[#8b2635] text-white"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    生成双盘合盘深度报告
                  </button>
                )}
              </div>

              {(aiAnswer || aiError || aiLoading) && (
                <div
                  className={`rounded-xl border p-3.5 ${
                    isInk ? "border-amber-400/30 bg-[#101319]" : "border-[#dfd5c3] bg-[#faf6ee]"
                  }`}
                >
                  {aiLoading && !aiAnswer && (
                    <div className="opacity-70 animate-pulse">正在基于双向飞星四化矩阵生成关系推演…</div>
                  )}
                  {aiError && <div className="text-rose-500">{aiError}</div>}
                  {aiAnswer && (
                    <div className={`prose prose-sm max-w-none text-[13px] ${isInk ? "prose-invert" : ""}`}>
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiAnswer}</ReactMarkdown>
                    </div>
                  )}
                </div>
              )}

              {/* 十二地支同位叠盘速查 */}
              <details className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                <summary className="cursor-pointer font-semibold">展开十二地支宫位叠合对照表</summary>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
                  {computed.report.overlays.map((o) => (
                    <div
                      key={o.branch}
                      className={`rounded-lg border p-2 ${
                        o.highlight
                          ? isInk
                            ? "border-amber-400/50 bg-amber-400/10"
                            : "border-[#8b2635]/40 bg-[#fff8eb]"
                          : isInk
                            ? "border-white/10"
                            : "border-stone-200"
                      }`}
                    >
                      <div className="font-mono font-bold mb-0.5">{o.branch}宫叠合</div>
                      <div>A {o.aPalaceName}：{o.aStars}</div>
                      <div>B {o.bPalaceName}：{o.bStars}</div>
                    </div>
                  ))}
                </div>
              </details>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
