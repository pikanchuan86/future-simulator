"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  BookmarkPlus,
  CheckCircle2,
  Compass,
  Send,
  Sparkles,
  Square,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import {
  SAMPLE_PROFILE,
  buildZiweiFocusQuestion,
  buildZiweiSystemContext,
  computeFlyingRays,
  detectClassicPatterns,
  surroundedIndices,
  type AiReadingStyle,
  type AstrolabeTheme,
  type HoroscopeLayer,
  type HoroscopeSnapshot,
  type ZiweiFullChart,
  type ZiweiVerificationNote,
} from "@/lib/ziwei";

type Props = {
  chart: ZiweiFullChart;
  horoscope: HoroscopeSnapshot | null;
  activeLayer: HoroscopeLayer;
  selectedIndex: number;
  profileId: string;
  theme: AstrolabeTheme;
  notes: ZiweiVerificationNote[];
  onSelectPalace: (index: number) => void;
  onAddNote: (note: ZiweiVerificationNote) => void;
  onUpdateNote: (id: string, patch: Partial<ZiweiVerificationNote>) => void;
  onDeleteNote: (id: string) => void;
};

type ReadingTurn = {
  id: string;
  palaceName: string;
  layer: HoroscopeLayer;
  style: AiReadingStyle;
  question: string;
  answer: string;
  statusText?: string;
  error?: string;
  savedNote?: boolean;
};

function quickPromptsForPalace(palaceName: string, layerLabel: string): string[] {
  const base: Record<string, string[]> = {
    命宫: ["深度解析我的核心性格底色、天赋优势与最容易踩的盲区", `${layerLabel}整体运势主线与最值得押注的方向`],
    官禄: ["我的事业发展路径、适合的岗位/行业以及晋升或转型信号", `${layerLabel}事业机会、变动节点与职场避坑`],
    财帛: ["我的正财与偏财模式、赚钱抓手与漏财风险点", `${layerLabel}财务流向与投资/现金流注意事项`],
    夫妻: ["我的感情互动模式、理想伴侣特质与亲密关系课题", `${layerLabel}感情进展、桃花或关系磨合节点`],
    迁移: ["外出发展、异地机遇、人际贵人与外界形象拆解", `${layerLabel}出行变动、外部机会与防小人提示`],
    田宅: ["置业/资产沉淀节奏、家庭环境与安全感来源", `${layerLabel}居住变动或不动产相关时机`],
    福德: ["精神内耗来源、情绪恢复方式与长期幸福感密码", `${layerLabel}心态起伏与能量管理建议`],
    疾厄: ["体质短板、压力反应部位与作息养生重点（非医疗诊断）", `${layerLabel}精力消耗高峰期与保养提醒`],
  };
  return (
    base[palaceName] ?? [
      `深度解读「${palaceName}」星曜组合、三方四正与飞星四化象义`,
      `${layerLabel}对「${palaceName}」的引动、现实机会与避坑建议`,
    ]
  );
}

const WARMUP_MEM_CACHE = new Map<string, string>();
const WARMUP_STORAGE_PREFIX = "jl_ziwei_warmup_v1:";
const SAMPLE_STATIC_WARMUP =
  "**命宫底色（空宫借日月格）**：命宫无主星借对宫太阳（化禄）与太阴（化科），外显灵活、善交际又心思细腻，外出或外部舞台比守原地更易出彩；同宫见火星陀罗，宜防开局急、收尾拖。\n\n" +
  "**流年提示**：流年机会与压力并存，合作与资源类事项先谈清权责再推进。点击上方「新建排盘」输入你的生辰后，将自动用本机 AI 预热你的专属命盘速览。";

function readWarmupCache(key: string): string {
  const mem = WARMUP_MEM_CACHE.get(key);
  if (mem) return mem;
  if (typeof window === "undefined") return "";
  try {
    const stored = window.sessionStorage.getItem(WARMUP_STORAGE_PREFIX + key) || "";
    if (stored) WARMUP_MEM_CACHE.set(key, stored);
    return stored;
  } catch {
    return "";
  }
}

function writeWarmupCache(key: string, value: string): void {
  WARMUP_MEM_CACHE.set(key, value);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(WARMUP_STORAGE_PREFIX + key, value);
  } catch {
    // ignore storage quota errors
  }
}

function defaultDueDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ZiweiAiPanel({
  chart,
  horoscope,
  activeLayer,
  selectedIndex,
  profileId,
  theme,
  notes,
  onSelectPalace,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: Props) {
  const isInk = theme === "ink";
  const [tab, setTab] = useState<"ai" | "palace" | "verify">("ai");
  const [style, setStyle] = useState<AiReadingStyle>("plain");
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<ReadingTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [warmup, setWarmup] = useState<{ key: string; text: string; status: "idle" | "loading" | "ready"; saved?: boolean }>({
    key: "",
    text: "",
    status: "idle",
  });
  const abortRef = useRef<AbortController | null>(null);
  const warmupAbortRef = useRef<AbortController | null>(null);

  const targetYear = horoscope?.targetDate.slice(0, 4) ?? "2026";
  const warmupKey = `${profileId}:${chart.solarDate}:${chart.shichen}:${chart.schoolConfig.school}:${targetYear}`;

  // 命盘静默预热：默认示例盘直接用静态速览（0 GPU 消耗，防引流高峰打满队列）；
  // 用户新建或修改为自己的真实命盘后，延迟 650ms 在后台用本机 AI 预热速览与 oMLX 热内存 KV 缓存。
  useEffect(() => {
    let cancelled = false;
    const isUnmodifiedSample =
      profileId === SAMPLE_PROFILE.id &&
      chart.solarDate === "1990-8-16" &&
      chart.shichen === "午时";

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      if (isUnmodifiedSample) {
        setWarmup({ key: warmupKey, text: SAMPLE_STATIC_WARMUP, status: "ready" });
        return;
      }
      const cached = readWarmupCache(warmupKey);
      if (cached) {
        setWarmup({ key: warmupKey, text: cached, status: "ready" });
        return;
      }
      if (abortRef.current) return; // 用户正在主动提问，不争抢 GPU

      const ctrl = new AbortController();
      warmupAbortRef.current = ctrl;
      setWarmup({ key: warmupKey, text: "", status: "loading" });

      try {
        const ziweiContext = buildZiweiSystemContext(chart);
        const prompt = buildZiweiFocusQuestion(chart, horoscope, {
          palaceIndex: chart.mingPalaceIndex,
          activeLayer: "yearly",
          style: "plain",
          question: `请用 160 字内给出极简「本盘瞬览」：1) 命宫核心性格与最大优势；2) ${targetYear}流年最值得抓住的一件事与一个避坑提醒。`,
        });
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            lang: "zh",
            ziweiMode: true,
            ziweiContext,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (!res.ok || !res.body) {
          if (!cancelled) setWarmup({ key: warmupKey, text: "", status: "idle" });
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        let acc = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            const s = line.trim();
            if (!s) continue;
            try {
              const obj = JSON.parse(s) as { type?: string; text?: string };
              if (obj.type === "text" && obj.text) {
                acc += obj.text;
                if (!cancelled) setWarmup({ key: warmupKey, text: acc, status: "loading" });
              } else if (obj.type === "text_replace") {
                acc = obj.text ?? "";
                if (!cancelled) setWarmup({ key: warmupKey, text: acc, status: "loading" });
              }
            } catch {
              // ignore malformed lines
            }
          }
        }
        const finalText = acc.trim();
        if (!cancelled && finalText) {
          writeWarmupCache(warmupKey, finalText);
          setWarmup({ key: warmupKey, text: finalText, status: "ready" });
        } else if (!cancelled) {
          setWarmup({ key: warmupKey, text: "", status: "idle" });
        }
      } catch {
        if (!cancelled) setWarmup({ key: warmupKey, text: "", status: "idle" });
      } finally {
        if (warmupAbortRef.current === ctrl) warmupAbortRef.current = null;
      }
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      warmupAbortRef.current?.abort();
      warmupAbortRef.current = null;
    };
  }, [warmupKey, profileId, chart, horoscope, targetYear]);

  const palace = chart.palaces[selectedIndex] ?? chart.palaces[chart.mingPalaceIndex];
  const surr = useMemo(() => surroundedIndices(palace.index), [palace.index]);
  const rays = useMemo(
    () => computeFlyingRays(chart.palaces, palace.index, chart.schoolConfig.school),
    [chart.palaces, palace.index, chart.schoolConfig.school],
  );
  const patterns = useMemo(() => detectClassicPatterns(chart), [chart]);

  const activeSlice = horoscope && activeLayer !== "origin" ? horoscope[activeLayer] : null;
  const layerLabel = activeSlice
    ? `${horoscope?.targetDate.slice(0, 4)}年${activeSlice.label}`
    : "本命格局";
  const quickPrompts = useMemo(
    () => quickPromptsForPalace(palace.name, layerLabel),
    [palace.name, layerLabel],
  );

  const profileNotes = useMemo(
    () => notes.filter((n) => n.profileId === profileId),
    [notes, profileId],
  );

  const stopReading = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  const askAi = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || loading) return;
    // 用户主动提问时立刻让出后台预热，确保 100% 优先响应
    warmupAbortRef.current?.abort();
    warmupAbortRef.current = null;
    setTab("ai");
    setQuestion("");

    const ziweiContext = buildZiweiSystemContext(chart);
    const prompt = buildZiweiFocusQuestion(chart, horoscope, {
      palaceIndex: palace.index,
      activeLayer,
      style,
      question: q,
    });

    const turnId = `t-${Date.now().toString(36)}`;
    const initialTurn: ReadingTurn = {
      id: turnId,
      palaceName: palace.name,
      layer: activeLayer,
      style,
      question: q,
      answer: "",
      statusText: "正在基于精确星盘推演…",
    };
    setTurns((prev) => [initialTurn, ...prev]);
    setLoading(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          lang: "zh",
          ziweiMode: true,
          ziweiContext,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok || !res.body) {
        const msg = await res.text().catch(() => "服务暂时不可用");
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, error: msg || "断盘请求失败", statusText: "" } : t)),
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let acc = "";

      const applyLine = (line: string) => {
        const s = line.trim();
        if (!s) return;
        let obj: { type?: string; text?: string };
        try {
          obj = JSON.parse(s);
        } catch {
          return;
        }
        if (obj.type === "status" && obj.text) {
          setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, statusText: obj.text } : t)));
        } else if (obj.type === "text" && obj.text) {
          acc += obj.text;
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, answer: acc, statusText: "" } : t)),
          );
        } else if (obj.type === "text_replace") {
          acc = obj.text ?? "";
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, answer: acc, statusText: "" } : t)),
          );
        } else if (obj.type === "error") {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, error: obj.text || "断盘中断", statusText: "" } : t,
            ),
          );
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) applyLine(line);
      }
      if (buf.trim()) applyLine(buf);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? { ...t, error: "连接本机断盘引擎失败，请稍后重试。", statusText: "" }
              : t,
          ),
        );
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

  const saveTurnAsNote = (t: ReadingTurn) => {
    const snippet = t.answer.replace(/[#*`>\n]+/g, " ").trim().slice(0, 140);
    onAddNote({
      id: `v-${Date.now().toString(36)}`,
      profileId,
      profileName: chart.input.name || "未命名命盘",
      palaceName: t.palaceName,
      layer: t.layer,
      targetDate: horoscope?.targetDate ?? new Date().toISOString().slice(0, 10),
      claim: `${t.question} → ${snippet}${t.answer.length > 140 ? "…" : ""}`,
      dueDate: defaultDueDate(),
      verdict: "pending",
      createdAt: new Date().toISOString(),
    });
    setTurns((prev) => prev.map((x) => (x.id === t.id ? { ...x, savedNote: true } : x)));
  };

  const cardCls = isInk
    ? "border-[#232938] bg-[#11141C] text-slate-100"
    : "border-[#E2D9C8] bg-[#FCF9F3] text-[#2C2520]";

  return (
    <div className={`flex flex-col rounded-[18px] border overflow-hidden h-full shadow-xs ${cardCls}`}>
      {/* 顶部三页签 */}
      <div
        className={`flex items-center justify-between border-b px-3.5 py-2.5 ${
          isInk ? "border-[#232938]" : "border-[#E6DEC9]"
        }`}
      >
        <div
          className={`inline-flex items-center rounded-xl p-0.5 border ${
            isInk ? "border-white/[0.08] bg-[#0B0D12]" : "border-[#E4DBC8] bg-[#F3EDE2]"
          }`}
        >
          {(
            [
              ["ai", "AI 断盘"],
              ["palace", "本宫详析"],
              ["verify", `复盘 (${profileNotes.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-[9px] px-2.5 py-1 font-serif-cn text-xs cursor-pointer transition ${
                tab === id
                  ? isInk
                    ? "bg-[#EBC87D] text-[#0B0D12] font-bold"
                    : "bg-[#9E2A2B] text-[#FCF9F3] font-bold"
                  : isInk
                    ? "text-slate-400 hover:text-slate-200"
                    : "text-[#6D6357] hover:text-[#2C2520]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "ai" && (
          <div
            className={`flex items-center rounded-lg border p-0.5 text-[11px] ${
              isInk ? "border-white/10 bg-[#0B0D12]" : "border-[#DFD5C2] bg-[#FFFDF8]"
            }`}
          >
            {(
              [
                ["plain", "白话"],
                ["pro", "专业"],
              ] as [AiReadingStyle, string][]
            ).map(([s, label]) => (
              <button
                key={s}
                type="button"
                onClick={() => setStyle(s)}
                className={`rounded-md px-2 py-0.5 cursor-pointer transition ${
                  style === s
                    ? isInk
                      ? "bg-white/15 text-[#EBC87D] font-semibold"
                      : "bg-[#2C2520] text-[#FCF9F3] font-semibold"
                    : "opacity-60 hover:opacity-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 当前焦点宫位状态条 */}
      <div
        className={`flex items-center justify-between gap-2 px-3.5 py-2 text-[11.5px] border-b ${
          isInk
            ? "border-[#232938] bg-[#0D1017] text-slate-300"
            : "border-[#E6DEC9] bg-[#F5EFE3] text-[#5C5349]"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Compass className={`w-3.5 h-3.5 shrink-0 ${isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"}`} />
          <span className="truncate font-serif-cn">
            锁定 <strong className={isInk ? "text-slate-100" : "text-[#2C2520]"}>{palace.name}</strong>[{palace.heavenlyStem}
            {palace.earthlyBranch}]
            {activeSlice ? ` · ${activeSlice.label}叠${activeSlice.palaceNames[palace.index]}` : ""}
          </span>
        </div>
        <span className="text-[10px] opacity-65 shrink-0">盘面锁定 · 零编星</span>
      </div>

      {/* 主体内容区 */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 min-h-[320px] lg:max-h-[620px]">
        {tab === "ai" && (
          <>
            {/* 一键点宫追问卡片 */}
            <div className="space-y-1.5">
              <div className="text-[11px] opacity-70 flex items-center gap-1">
                <Sparkles className="w-3 h-3" />
                点宫即问（自动注入精确星曜 + 三方四正 + 飞星四化）：
              </div>
              <div className="flex flex-col gap-1.5">
                {quickPrompts.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={loading}
                    onClick={() => askAi(p)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer disabled:opacity-50 ${
                      isInk
                        ? "border-white/10 bg-white/[0.03] hover:border-amber-400/50 hover:bg-white/[0.06]"
                        : "border-[#e6dcc9] bg-white hover:border-[#8b2635]/50 hover:bg-[#fffaf0]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* 命盘瞬览预热卡（< 50ms 命中缓存，同时预热 oMLX 12 宫 KV 前缀） */}
            {warmup.key === warmupKey && (warmup.text || warmup.status === "loading") && (
              <div
                className={`rounded-xl border p-3 space-y-1.5 ${
                  isInk
                    ? "border-amber-400/30 bg-amber-400/[0.06]"
                    : "border-amber-600/25 bg-[#fffaf0]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                    <Zap className="w-3 h-3" />
                    本盘瞬览（{targetYear}流年 · {warmup.status === "ready" ? "已预热" : "后台预热中…"}）
                  </span>
                  {warmup.status === "ready" && warmup.text && (
                    <button
                      type="button"
                      disabled={warmup.saved}
                      onClick={() => {
                        onAddNote({
                          id: `v-${Date.now().toString(36)}`,
                          profileId,
                          profileName: chart.input.name || "未命名命盘",
                          palaceName: "命宫/流年",
                          layer: "yearly",
                          targetDate: horoscope?.targetDate ?? new Date().toISOString().slice(0, 10),
                          claim: warmup.text.replace(/[#*`>\n]+/g, " ").trim().slice(0, 160),
                          dueDate: defaultDueDate(),
                          verdict: "pending",
                          createdAt: new Date().toISOString(),
                        });
                        setWarmup((w) => ({ ...w, saved: true }));
                      }}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] cursor-pointer ${
                        warmup.saved
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isInk
                            ? "bg-white/10 text-amber-200 hover:bg-white/15"
                            : "bg-amber-100/80 text-amber-900 hover:bg-amber-200/80"
                      }`}
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      {warmup.saved ? "已存复盘卡" : "存为应验卡"}
                    </button>
                  )}
                </div>
                {warmup.text ? (
                  <div className={`prose prose-sm max-w-none text-[12.5px] leading-relaxed ${isInk ? "prose-invert" : ""}`}>
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{warmup.text}</ReactMarkdown>
                  </div>
                ) : (
                  <div className="text-[11.5px] opacity-70 animate-pulse">正在静默预热本盘命宫与流年要点…</div>
                )}
              </div>
            )}

            {/* 对话结果列表 */}
            <div className="space-y-3">
              {turns.map((t) => (
                <div
                  key={t.id}
                  className={`rounded-xl border p-3 space-y-2 ${
                    isInk ? "border-white/10 bg-[#101319]" : "border-stone-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] opacity-75">
                    <span>
                      {t.palaceName} · {t.style === "plain" ? "白话决策版" : "专业术数版"}
                    </span>
                    {t.answer && !loading && (
                      <button
                        type="button"
                        disabled={t.savedNote}
                        onClick={() => saveTurnAsNote(t)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] cursor-pointer ${
                          t.savedNote
                            ? "text-emerald-600 dark:text-emerald-400"
                            : isInk
                              ? "bg-white/10 text-amber-300 hover:bg-white/15"
                              : "bg-amber-50 text-amber-800 hover:bg-amber-100"
                        }`}
                      >
                        <BookmarkPlus className="w-3 h-3" />
                        {t.savedNote ? "已存复盘卡" : "存为应验卡"}
                      </button>
                    )}
                  </div>

                  <div className="text-xs font-semibold">{t.question}</div>

                  {t.statusText && (
                    <div className="text-xs opacity-70 animate-pulse">{t.statusText}</div>
                  )}

                  {t.error && (
                    <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-2.5 py-2 text-xs text-rose-600 dark:text-rose-300">
                      {t.error}
                    </div>
                  )}

                  {t.answer && (
                    <div
                      className={`prose prose-sm max-w-none text-[13px] leading-relaxed ${
                        isInk ? "prose-invert" : ""
                      }`}
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{t.answer}</ReactMarkdown>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "palace" && (
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5">
              <div className="font-semibold text-sm">
                {palace.name} [{palace.heavenlyStem}
                {palace.earthlyBranch}]
                {palace.isBodyPalace ? " · 身宫" : ""}
                {palace.isOriginalPalace ? " · 来因宫" : ""}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11.5px]">
                <div className={`rounded-lg p-2 ${isInk ? "bg-white/[0.04]" : "bg-stone-50"}`}>
                  <div className="opacity-65">主星</div>
                  <div className="mt-0.5 font-semibold">
                    {palace.majorStars.length
                      ? palace.majorStars
                          .map(
                            (s) =>
                              `${s.name}${s.brightness ? `(${s.brightness})` : ""}${s.mutagen ? `[${s.mutagen}]` : ""}`,
                          )
                          .join("、")
                      : "空宫（借对宫）"}
                  </div>
                </div>
                <div className={`rounded-lg p-2 ${isInk ? "bg-white/[0.04]" : "bg-stone-50"}`}>
                  <div className="opacity-65">辅煞星</div>
                  <div className="mt-0.5">
                    {palace.minorStars.map((s) => `${s.name}${s.mutagen ? `[${s.mutagen}]` : ""}`).join("、") || "无"}
                  </div>
                </div>
              </div>
              <div className={`rounded-lg p-2 text-[11px] ${isInk ? "bg-white/[0.04]" : "bg-stone-50"}`}>
                <span className="opacity-65">杂曜与十二神：</span>
                {palace.adjectiveStars.map((s) => s.name).join("、") || "无"} ｜ 长生:
                {palace.changsheng12} · 博士:{palace.boshi12} · 将前:{palace.jiangqian12} · 岁前:
                {palace.suiqian12}
              </div>
              {palace.ages.length > 0 && (
                <div className={`rounded-lg p-2 text-[11px] font-mono ${isInk ? "bg-white/[0.04]" : "bg-stone-50"}`}>
                  <span className="opacity-65 font-sans">本宫小限虚岁：</span>
                  {palace.ages.slice(0, 8).join("、")} 岁
                </div>
              )}
            </div>

            {patterns.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-semibold">本盘经典格局（点击一键问 AI 成格/破格）</div>
                <div className="space-y-1.5">
                  {patterns.map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        void askAi(
                          `请深度拆解「${pt.name}」（依据：${pt.basis}）在我这张命盘里是真成格还是有破格？结合当前运限，我在现实中怎么发挥格局优势、避开陷阱？`,
                        )
                      }
                      className={`w-full rounded-xl border p-2.5 text-left cursor-pointer transition disabled:opacity-50 ${
                        isInk
                          ? "border-white/10 bg-white/[0.03] hover:border-amber-400/50"
                          : "border-stone-200 bg-white hover:border-[#8b2635]/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{pt.name}</span>
                        <span className="text-[10px] opacity-65">{pt.basis}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] opacity-80 leading-relaxed">{pt.summary}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="font-semibold">三方四正（点击切换宫位）</div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    ["对宫", surr.opposite],
                    ["三合", surr.career],
                    ["三合", surr.wealth],
                  ] as [string, number][]
                ).map(([role, idx]) => {
                  const sp = chart.palaces[idx];
                  return (
                    <button
                      key={`${role}-${idx}`}
                      type="button"
                      onClick={() => onSelectPalace(idx)}
                      className={`flex items-center justify-between rounded-xl border px-2.5 py-2 text-left cursor-pointer ${
                        isInk
                          ? "border-white/10 hover:bg-white/5"
                          : "border-stone-200 hover:bg-stone-50"
                      }`}
                    >
                      <span>
                        <span className="opacity-65 mr-1.5">{role}</span>
                        <strong>
                          {sp.name}[{sp.heavenlyStem}
                          {sp.earthlyBranch}]
                        </strong>
                      </span>
                      <span className="opacity-80 truncate max-w-[180px]">
                        {sp.majorStars.map((s) => s.name).join("、") || "空宫"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold">宫干（{palace.heavenlyStem}）飞星四化</div>
              <div className="space-y-1">
                {rays.map((r) => (
                  <button
                    key={r.mutagen}
                    type="button"
                    onClick={() => onSelectPalace(r.toIndex)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left cursor-pointer ${
                      isInk ? "bg-white/[0.04] hover:bg-white/[0.08]" : "bg-stone-50 hover:bg-stone-100"
                    }`}
                  >
                    <span>
                      化<strong>{r.mutagen}</strong>（{r.star}）
                    </span>
                    <span>
                      → <strong>{r.toPalaceName}</strong>
                      {r.isOutwardSelf ? "（离心自化）" : r.isInwardOpposite ? "（向心自化/冲对宫）" : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "verify" && (
          <div className="space-y-2.5 text-xs">
            {profileNotes.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center opacity-70 leading-relaxed">
                还没有应验复盘记录。
                <br />
                在「AI 断盘」拿到流年/宫位判断后，点右上角「存为应验卡」，到期即可打勾验证准度。
              </div>
            ) : (
              profileNotes.map((n) => (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 space-y-2 ${
                    isInk ? "border-white/10 bg-[#101319]" : "border-stone-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] opacity-75">
                    <span>
                      {n.palaceName} · 目标 {n.targetDate} · 复盘 {n.dueDate}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(n.id)}
                      aria-label="删除复盘卡"
                      className="text-rose-500 hover:opacity-100 opacity-70 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="leading-relaxed">{n.claim}</div>
                  <div className="flex items-center gap-1.5 pt-1">
                    {(
                      [
                        ["hit", "应验", CheckCircle2],
                        ["partial", "部分", Sparkles],
                        ["miss", "落空", XCircle],
                      ] as const
                    ).map(([v, label, Icon]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onUpdateNote(n.id, { verdict: v })}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                          n.verdict === v
                            ? v === "hit"
                              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold"
                              : v === "partial"
                                ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold"
                                : "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold"
                            : isInk
                              ? "border-white/10 opacity-70 hover:opacity-100"
                              : "border-stone-200 opacity-75 hover:opacity-100"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* 底部输入框（AI 断盘专用） */}
      {tab === "ai" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askAi(question);
          }}
          className={`flex items-center gap-2 border-t p-2.5 ${
            isInk ? "border-[#232938] bg-[#0D1017]" : "border-[#E6DEC9] bg-[#F5EFE3]"
          }`}
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`围绕「${palace.name}」自由提问，例如：下半年适合跳槽吗？`}
            className={`flex-1 rounded-xl border px-3 py-2 text-xs outline-none ${
              isInk
                ? "border-white/12 bg-[#11141C] text-slate-100 placeholder:text-slate-500"
                : "border-[#DFD5C2] bg-[#FFFDF8] text-[#2C2520] placeholder:text-[#9A8F80]"
            }`}
          />
          {loading ? (
            <button
              type="button"
              onClick={stopReading}
              className="inline-flex items-center gap-1 rounded-xl bg-[#A4243B] px-3 py-2 text-xs font-semibold text-[#FCF9F3] cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              停止
            </button>
          ) : (
            <button
              type="submit"
              disabled={!question.trim()}
              className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-2 font-serif-cn text-xs font-bold cursor-pointer disabled:opacity-40 transition ${
                isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              断盘
            </button>
          )}
        </form>
      )}
    </div>
  );
}
