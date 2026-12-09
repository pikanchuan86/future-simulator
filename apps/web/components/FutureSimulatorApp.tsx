"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentPropsWithoutRef } from "react";
import Link from "next/link";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  X, ChevronDown, ChevronRight, ExternalLink, FileClock, History, LoaderCircle, Plus, Send,
  UserRound, ArrowUpRight, MessageSquare, SlidersHorizontal, Cpu, GraduationCap, TrendingUp,
  ShieldCheck, Copy, Check, ImageDown, CalendarPlus, AlertCircle, RotateCcw, CloudUpload, Mic, Compass,
} from "lucide-react";
import { PUBLIC_MODEL_OPTIONS, DEFAULT_MODEL_ID } from "@/lib/models-public";
import { PERSONAS, DEFAULT_PERSONA, getPersona } from "@/lib/personas";
import {
  UI, fmtDate, footerDisclaimer, publicErrorText, buildShareText, type Lang, type Verdict,
} from "@/lib/i18n";
import { supabase, supabaseEnabled } from "@/lib/supabase";
import {
  isUnsafeFollowup, questionKind as classifyQuestionKind, riskKinds, type QuestionKind, type RiskKind,
} from "@/lib/question";
import { analyticsSessionId, setAnalyticsUserId, trackProductEvent } from "@/lib/product-analytics";
import type { Session } from "@supabase/supabase-js";
import {
  listConversations, loadMessages, listRecords, saveRecord, updateRecordVerdict,
  updateReviewDate, syncLocalChat, deleteRecord as deleteCloudRecord, type ConvRow,
} from "@/lib/db";
import {
  normalizeResultHeader, parseAnswer, fallbackFutureAnswer,
  type PathItem, type SourceItem, type ResultHeader,
} from "@/lib/parse-answer";
import { sanitizeAssistantText } from "@/lib/sanitize";
import { dueReviewRecords, reconcileCloudRecords, sortRecordsForReview } from "@/lib/records";
import { hasAssistantFailure, isReviewablePrediction } from "@/lib/answer-status";
import { BrandMark } from "@/app/components/brand-mark";
import { BRAND_IMAGE } from "@/lib/brand";
import { modelHistory, questionLengthError } from "@/lib/chat-history";
import { resolveQuestion } from "@/lib/conversation-context";
import { LOCAL_CHATS_KEY, readLocalChats, updateLocalChats, upsertLocalChat, type LocalChat } from "@/lib/local-chats";
import { dateInputValue, parseReviewDate, suggestedReviewAt } from "@/lib/review-date";
import { canonicalReportBody } from "@/lib/report-body";
import { groundReportAnswer } from "@/lib/report-answer";
import { groundReportSources, isGroundedSource } from "@/lib/report-sources";
import { answerIntent } from "@/lib/answer-intent";
import {
  deliverMessage, deleteConversationWithPending, pendingMessages, queueMessage, type PendingMessage,
} from "@/lib/message-outbox";

const tr = (lang: Lang, zh: string, en: string) => (lang === "en" ? en : zh);

function MarkdownImage({ node, className, alt, ...props }: ComponentPropsWithoutRef<"img"> & { node?: unknown }) {
  void node;
  return (
    // Dynamic Hermes image URLs/data URLs are not known to Next's image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      alt={alt || "建联预测图谱"}
      loading="lazy"
      className={["my-3 max-h-[520px] w-full rounded-2xl border border-zinc-200 object-contain shadow-sm dark:border-zinc-800", className || ""].filter(Boolean).join(" ")}
    />
  );
}

const markdownComponents = { img: MarkdownImage };
const PROSE_CLS =
  "prose prose-zinc max-w-none break-words prose-sm dark:prose-invert prose-headings:font-semibold prose-h3:mb-2 prose-h3:mt-5 prose-h3:text-[15px] prose-p:my-2 prose-li:my-0.5 prose-pre:overflow-x-auto prose-table:block prose-table:overflow-x-auto prose-table:text-[13px] prose-th:bg-zinc-100 dark:prose-th:bg-zinc-800";

type Msg = {
  id?: string; created_at?: string; role: "user" | "assistant"; content: string;
  startedAt?: number; thinking?: string; searches?: string[]; record?: MemRecord;
  error?: string; intent?: "normal" | "future";
};

type MemRecord = {
  id: string; cloudState?: "pending" | "synced" | "local"; question: string; model: string;
  headline: string; credibility?: string; horizon?: string; paths?: PathItem[]; body?: string;
  credibilityReason?: string; sources?: SourceItem[]; dataAsOf?: string;
  createdAt: number; reviewAt: number; verdict: Verdict;
};

const VERDICTS: { key: Verdict; zh: string; en: string; activeCls: string }[] = [
  { key: "pending", zh: "待定", en: "Pending", activeCls: "bg-zinc-600 text-white" },
  { key: "hit", zh: "命中", en: "Hit", activeCls: "bg-hit text-white" },
  { key: "partial", zh: "部分", en: "Partial", activeCls: "bg-partial text-white" },
  { key: "miss", zh: "落空", en: "Miss", activeCls: "bg-miss text-white" },
];

const PATH_STYLES = [
  { bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
  { bar: "bg-brand", chip: "bg-brand-soft text-brand" },
  { bar: "bg-rose-500", chip: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300" },
  { bar: "bg-amber-500", chip: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300" },
];

const RISK_COPY: [RiskKind[], string, string][] = [
  [["medical"], "健康相关内容只作一般信息。若有胸痛、呼吸困难、自伤风险等急症,请立即联系当地急救或医院。", "Health answers are general information only. For urgent symptoms, contact local emergency care."],
  [["investment"], "这不是投资建议。不会给买卖指令、仓位或目标价,请自行核实并承担风险。", "This is not investment advice. No buy/sell, position sizing, or price-target guidance."],
  [["legal"], "法律相关内容只作一般信息。地区、证据和材料会改变判断,重要事项请咨询专业律师。", "Legal answers are general information only. Local jurisdiction and evidence can change the outcome."],
  [["education"], "教育政策取决于地区、年份、学段和适用对象。关键决策请核实当地官方口径。", "Education policy depends on region, year, grade, and applicant category. Verify official local rules."],
  [["local", "news"], "这可能依赖本地规则或最新事件。请以官方或权威来源核实。", "This may depend on current local rules or latest events. Verify official or authoritative sources."],
  [["minor", "sensitive"], "请避免填写不必要的敏感个人信息。", "Avoid sharing unnecessary sensitive personal data."],
];

const WAITING_CUES = {
  future: {
    start: {
      zh: ["正在识别关键变量…", "正在找历史参照类…", "正在核对现实锚点…", "正在拆可能路径…", "正在检查反证信号…"],
      en: ["Identifying key variables…", "Finding historical reference classes…", "Anchoring to current facts…", "Mapping possible paths…", "Checking falsifying signals…"],
    },
    conclusion: {
      zh: ["正在收束一句话判断…", "正在整理三条可能路径…", "正在标出关键不确定性…", "正在生成可复盘结论…"],
      en: ["Condensing the one-line judgment…", "Organizing possible paths…", "Marking key uncertainties…", "Finalizing a reviewable conclusion…"],
    },
  },
  normal: {
    zh: ["建联正在思考…", "正在组织答案…"],
    en: ["Jianlian is thinking…", "Organizing the answer…"],
  },
};

const PERSONA_HINTS_EN: Record<string, string> = {
  "": "Neutral", musk: "Cost & physics", taleb: "Risk & fragility", munger: "Moats",
  ilya: "Scaling", zhangyiming: "Algorithms", naval: "Leverage", pg: "Startups", jobs: "Products", sunyuchen: "Narratives",
};

const STREAM_FLUSH_MS = 50;
const subscribeSpeechSupport = () => () => {};
const noSpeechSupport = () => false;
const getSpeechSupport = () => {
  if (typeof window === "undefined") return false;
  const w = window as typeof window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
};

const recordsStorageKey = (userId: string | null | undefined) => (userId ? `fs_records_${userId}` : "fs_records_anon");
const clientMessageId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const saveLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };
const sourceHost = (url?: string) => { try { return url ? new URL(url).hostname.replace(/^www\./, "") : ""; } catch { return ""; } };
const icsText = (value: string) => value.replace(/[\\;,\n]/g, (m) => (m === "\n" ? "\\n" : `\\${m}`));

function sanitizeStreamingText(raw: string) {
  const i = raw.lastIndexOf("\n");
  return i < 0 ? raw : sanitizeAssistantText(raw.slice(0, i + 1)) + raw.slice(i + 1);
}

function displayMarkdown(text: string) {
  return text
    .replace(/(?:^|\n)\s*MEDIA:\s*`?((?:https?:\/\/|data:image\/)[^\s`"')]+)`?\s*(?=\n|$)/gi, "\n\n![建联预测图谱]($1)\n\n")
    .replace(/(?:^|\n)\s*MEDIA:\s*`?((?:\/|~\/|[A-Za-z]:[\\/])[^\s`"')]+\.(?:png|jpe?g|gif|webp))`?\s*(?=\n|$)/gi, "\n")
    .replace(/```\s*(?:future|json)?\s*\n?\s*\{[\s\S]*?(?:"headline"|"credibility"|"paths"|"followups"|"candidates"|"stocks"|"ticker"|"code")[\s\S]*?\}\s*\n?```/gi, "")
    .replace(/```\s*(?:future|json)\s*\n?\s*\{[\s\S]*$/i, "")
    .replace(/^\s*\{[\s\S]*?(?:"headline"|"credibility"|"paths"|"followups")[\s\S]*?\}\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitPredictionMap(markdown: string) {
  const images: string[] = [];
  const collect = (_match: string, url: string) => { images.push(`![建联预测图谱](${url})`); return "\n"; };
  const body = markdown
    .replace(/(?:^|\n)\s*MEDIA:\s*`?((?:https?:\/\/|data:image\/)[^\s`"')]+)`?\s*(?=\n|$)/gi, collect)
    .replace(/!\[(?:建联预测图谱|建联漫画)\]\(([^)]+)\)/gi, collect)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { body, mapMarkdown: [...new Set(images)].join("\n\n") };
}

function normalizeStatus(text: string, kind: QuestionKind, lang: Lang) {
  const s = text.trim();
  if (!s || /已连接|建联处理中/.test(s)) return "";
  if (/图谱|生成图|漫画|image/i.test(s)) return tr(lang, "🧩 正在整理预测结构…", "🧩 Structuring the prediction…");
  if (/查现状/.test(s)) return tr(lang, "正在查现状…", "Checking current facts…");
  if (/查资料|搜索|search|读取|web/i.test(s)) return tr(lang, "正在查资料…", "Searching sources…");
  if (/回答/.test(s)) return tr(lang, "正在回答…", "Answering…");
  return kind === "future" ? tr(lang, "🧭 正在识别关键变量…", "🧭 Identifying key variables…") : tr(lang, "正在回答…", "Answering…");
}

function riskNotice(risks: RiskKind[], lang: Lang) {
  if (!risks.length) return null;
  const hit = RISK_COPY.find(([keys]) => keys.some((k) => risks.includes(k)));
  return hit ? tr(lang, hit[1], hit[2]) : null;
}

function loadStoredRecords(userId?: string | null): MemRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const key = recordsStorageKey(userId);
    const saved = localStorage.getItem(key);
    if (saved) {
      const records: MemRecord[] = JSON.parse(saved);
      if (userId && records.some((r) => !r.cloudState) && !localStorage.getItem(`${key}_legacy_backup`)) {
        try { localStorage.setItem(`${key}_legacy_backup`, saved); }
        catch { return records.map((r) => (r.cloudState ? r : { ...r, cloudState: "local" })); }
      }
      return records;
    }
    if (!userId) {
      const legacy = localStorage.getItem("fs_records");
      if (legacy) {
        localStorage.setItem(key, legacy);
        localStorage.removeItem("fs_records");
        return JSON.parse(legacy);
      }
    }
  } catch { /* ignore */ }
  return [];
}

function cloudToMem(r: Awaited<ReturnType<typeof listRecords>>[number]): MemRecord {
  return {
    id: r.id, question: r.question, model: r.model, headline: r.headline,
    credibility: r.credibility ?? undefined, horizon: r.horizon ?? undefined, paths: r.paths ?? undefined,
    body: r.body ?? undefined, credibilityReason: r.credibility_reason ?? undefined,
    sources: Array.isArray(r.sources) ? (r.sources as SourceItem[]) : undefined,
    dataAsOf: r.data_as_of ?? undefined, createdAt: new Date(r.created_at).getTime(),
    reviewAt: new Date(r.review_at).getTime(), verdict: r.verdict,
  };
}

function downloadCalendarReminder(record: MemRecord, lang: Lang) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const title = tr(lang, "复盘建联预测", "Review Jianlian prediction");
  const desc = tr(lang, `复盘问题：${record.question}\n结论：${record.headline}`, `Review: ${record.headline}`);
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Jianlian//Prediction Review//CN", "BEGIN:VEVENT",
    `UID:${record.id}@jianlian.site`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(new Date(record.reviewAt))}`, `DTEND:${stamp(new Date(record.reviewAt + 1_800_000))}`,
    `SUMMARY:${icsText(title)}`, `DESCRIPTION:${icsText(desc)}`, "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `jianlian-review-${record.reviewAt}.ics` });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  trackProductEvent("calendar_reminder", { mode: "future" });
}

function useDialogFocus(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => panelRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
      );
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { window.clearTimeout(timer); document.removeEventListener("keydown", onKeyDown); prev?.focus(); };
  }, [open]);
  return panelRef;
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, intervalMs);
    const onVis = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
  }, [intervalMs]);
  return now;
}

function useVisualViewportHeight() {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setHeight(Math.round(vv.height));
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
        window.requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
      }
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("orientationchange", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); window.removeEventListener("orientationchange", update); };
  }, []);
  return height;
}

function UserMenu({
  lang, email, dueCount, loggedIn, authEnabled, onDue, onRecords, onChats, onLogin, onSignOut,
}: {
  lang: Lang; email?: string; dueCount: number; loggedIn: boolean; authEnabled: boolean;
  onDue: () => void; onRecords: () => void; onChats: () => void; onLogin: () => void; onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const initial = email?.trim()?.[0]?.toUpperCase() || tr(lang, "我", "Y");

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const run = (fn: () => void) => { setOpen(false); fn(); };
  const itemCls = "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-700 transition-colors hover:bg-brand-soft hover:text-brand dark:text-zinc-200";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="menu"
        aria-label={tr(lang, "资料与复盘", "Account and reviews")}
        className="relative flex h-10 w-10 items-center justify-center rounded-full bg-brand text-sm font-medium text-white shadow-[0_6px_18px_-10px_rgba(27,107,93,0.7)] transition-transform hover:scale-[1.03]"
      >
        {loggedIn ? <span>{initial}</span> : <UserRound size={16} />}
        {dueCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-partial px-1 text-[10px] font-semibold text-white">{dueCount}</span>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+10px)] z-30 w-[16.5rem] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[0_18px_50px_-24px_rgba(20,32,28,0.45)]">
          <div className="border-b border-[var(--border)] px-3.5 py-3">
            <p className="text-sm text-zinc-900 dark:text-zinc-50">{loggedIn ? tr(lang, "我的资料", "Your archive") : tr(lang, "本机资料", "Local archive")}</p>
            <p className="mt-0.5 truncate text-[11px] text-zinc-400">{loggedIn ? email : tr(lang, "预测记录保存在当前浏览器", "Predictions stay in this browser")}</p>
          </div>
          <div className="p-1.5">
            <button type="button" role="menuitem" className={itemCls} onClick={() => run(onDue)}>
              <span className="inline-flex items-center gap-2"><FileClock size={15} />{tr(lang, "待复盘", "Due for review")}</span>
              {dueCount > 0 ? <span className="rounded-full bg-partial/15 px-1.5 text-[11px] font-medium text-partial">{dueCount}</span> : <span className="text-[11px] text-zinc-400">0</span>}
            </button>
            <button type="button" role="menuitem" className={itemCls} onClick={() => run(onRecords)}>
              <span className="inline-flex items-center gap-2"><History size={15} />{tr(lang, "预测记录", "Predictions")}</span>
            </button>
            <button type="button" role="menuitem" className={itemCls} onClick={() => run(onChats)}>
              <span className="inline-flex items-center gap-2"><UserRound size={15} />{tr(lang, "对话历史", "Chats")}</span>
            </button>
          </div>
          {authEnabled && (
            <div className="border-t border-[var(--border)] p-1.5">
              <button type="button" role="menuitem" className={itemCls} onClick={() => run(loggedIn ? onSignOut : onLogin)}>
                {loggedIn ? tr(lang, "退出登录", "Sign out") : tr(lang, "登录", "Sign in")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CredibilityBadge({ level, lang }: { level?: string; lang: Lang }) {
  const label = typeof level === "string" ? level : "";
  if (!label) return null;
  const tone = label.includes("高")
    ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
    : label.includes("低")
      ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900"
      : "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900";
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tone}`}>{tr(lang, "可信度", "Credibility")} {label}</span>;
}

function CopyButton({ text, lang }: { text: string; lang: Lang }) {
  const [done, setDone] = useState(false);
  const label = done ? tr(lang, "已复制", "Copied") : tr(lang, "复制结论", "Copy conclusion");
  return (
    <button
      onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ } }}
      className="action-icon" title={label} aria-label={label}
    >
      {done ? <Check size={16} /> : <Copy size={16} />}
    </button>
  );
}

function ShareCardButton({ header, lang }: { header: ResultHeader; lang: Lang }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button" disabled={busy} className="action-icon"
      title={tr(lang, "下载分享图", "Download share image")}
      aria-label={busy ? tr(lang, "正在生成分享图", "Saving image") : tr(lang, "下载分享图", "Download share image")}
      onClick={async () => {
        setBusy(true);
        try { const { downloadShareCard } = await import("@/lib/share-card"); await downloadShareCard(header, lang); }
        finally { setBusy(false); }
      }}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ImageDown size={16} />}
    </button>
  );
}

function ResultCard({ header, lang, onPathAsk }: { header: ResultHeader; lang: Lang; onPathAsk?: (path: PathItem) => void }) {
  const sources = (header.sources ?? []).filter((s) => s.title || s.url).slice(0, 6);
  const linkedCount = sources.filter((s) => /^https?:\/\//i.test(s.url || "")).length;
  const [credOpen, setCredOpen] = useState(false);
  return (
    <div className="mb-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        {header.headline ? <h2 className="result-headline">{header.headline}</h2> : <span />}
        <div className="flex shrink-0 flex-wrap gap-1.5 sm:justify-end">
          <CopyButton text={buildShareText(header, lang)} lang={lang} />
          <ShareCardButton header={header} lang={lang} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand ring-1 ring-inset ring-brand/25">
          <FileClock size={13} />{tr(lang, "建联报告", "Jianlian report")}
        </span>
        <button type="button" onClick={() => setCredOpen((o) => !o)} className="inline-flex">
          <CredibilityBadge level={header.credibility} lang={lang} />
        </button>
        {header.horizon && (
          <span className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {tr(lang, "时间尺度", "Horizon")} · {header.horizon}
          </span>
        )}
        <span className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          {linkedCount > 0 ? tr(lang, `证据 · ${linkedCount} 条可核验`, `Evidence · ${linkedCount} linked`) : tr(lang, "数据新鲜度 · 需核实", "Freshness · needs verification")}
        </span>
      </div>
      {(credOpen || header.credibility_reason) && header.credibility_reason && (
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">{header.credibility_reason}</p>
      )}
      {sources.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-zinc-500">{tr(lang, `查看来源 (${sources.length})`, `Sources (${sources.length})`)}</summary>
          <div className="mt-2 grid gap-2">
            {sources.map((src, i) => {
              const host = sourceHost(src.url);
              const title = src.title || host || `${tr(lang, "来源", "Source")} ${i + 1}`;
              const inner = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">{title}</span>
                    <span className="mt-0.5 block text-[11px] text-zinc-400">
                      {[host, src.published_at].filter(Boolean).join(" · ") || tr(lang, "来源信息待补全", "Source details unavailable")}
                    </span>
                    {src.supports && <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">{tr(lang, "支持判断：", "Supports: ")}{src.supports}</span>}
                  </span>
                  {src.url && <ExternalLink size={14} className="mt-0.5 shrink-0 text-zinc-400" />}
                </>
              );
              return src.url ? (
                <a key={`${src.url}-${i}`} href={src.url} target="_blank" rel="noreferrer" className="result-source hover:border-brand hover:bg-brand-soft">{inner}</a>
              ) : (
                <div key={`${src.title}-${i}`} className="result-source">{inner}</div>
              );
            })}
          </div>
        </details>
      )}
      {header.paths && header.paths.length > 0 && (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {header.paths.map((p, i) => {
            const s = PATH_STYLES[i % PATH_STYLES.length];
            const Tag = onPathAsk ? "button" : "div";
            return (
              <Tag key={i} type={onPathAsk ? "button" : undefined} onClick={onPathAsk ? () => onPathAsk(p) : undefined} className="result-path">
                <div className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} />
                <div className="flex items-center justify-between gap-2 pl-1.5">
                  <span className="text-sm font-semibold">{p.name}</span>
                  {p.prob && <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${s.chip}`}>{tr(lang, "可能", "Prob.")} {p.prob}</span>}
                </div>
                {p.summary && <p className="mt-1.5 pl-1.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">{p.summary}</p>}
                {onPathAsk && <p className="mt-2 pl-1.5 text-[11px] font-medium text-brand">{tr(lang, "顺着这条路追问 →", "Explore this path →")}</p>}
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CollapsibleBody({ markdown, lang }: { markdown: string; lang: Lang }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
      <button onClick={() => setOpen((o) => !o)} className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:hover:text-zinc-300">
        <span className={`transition-transform ${open ? "rotate-90" : ""}`}>▸</span>
        {tr(lang, "展开依据、信号和失效条件", "Basis, signals, and invalidation")}
      </button>
      {open && (
        <div className={PROSE_CLS}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{displayMarkdown(markdown)}</ReactMarkdown>
        </div>
      )}
    </div>
  );
}

function PredictionMapBlock({ markdown, lang }: { markdown: string; lang: Lang }) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const src = markdown.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1] ?? "";

  useEffect(() => {
    if (!previewSrc) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPreviewSrc(null); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [previewSrc]);

  if (!markdown.trim()) return null;
  return (
    <div className="mt-4 border-t border-zinc-200/70 pt-4 dark:border-zinc-800">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-500 dark:text-zinc-400">
        <span>{tr(lang, "预测图谱", "Prediction map")}</span>
        {src && <span className="text-zinc-400">{tr(lang, "点击放大", "Click to zoom")}</span>}
      </div>
      {src ? (
        <button
          type="button" aria-label={tr(lang, "放大查看预测图谱", "Zoom prediction map")}
          onClick={() => { setPreviewSrc(src); trackProductEvent("map_zoom"); }}
          className="block w-full cursor-zoom-in rounded-2xl text-left focus:outline-none focus:ring-2 focus:ring-brand/40"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="建联预测图谱" loading="lazy" className="my-0 max-h-[520px] w-full rounded-2xl border border-zinc-200 object-contain shadow-sm dark:border-zinc-800" />
        </button>
      ) : (
        <div className="prose prose-zinc max-w-none break-words prose-sm dark:prose-invert prose-img:my-0">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{markdown}</ReactMarkdown>
        </div>
      )}
      {previewSrc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-label="预测图谱预览" onClick={() => setPreviewSrc(null)}>
          <button type="button" aria-label="关闭预测图谱预览" onClick={(e) => { e.stopPropagation(); setPreviewSrc(null); }} className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-zinc-700 shadow-lg transition-colors hover:bg-white">
            <X size={20} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={previewSrc} alt="建联预测图谱放大预览" className="max-h-[92vh] max-w-[96vw] rounded-xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

function PredictionCta({
  record, loggedIn, lang, onOpenRecords, onLogin, onReviewDate,
}: {
  record: MemRecord; loggedIn: boolean; lang: Lang;
  onOpenRecords: () => void; onLogin: () => void; onReviewDate: (id: string, value: string) => void;
}) {
  const reviewLabel = fmtDate(record.reviewAt, lang);
  const now = useNow();
  return (
    <div className="review-footer">
      <p className="flex items-center gap-2 font-medium">
        <Check size={14} className="shrink-0 text-brand" />
        {tr(lang, `${record.cloudState === "local" ? "预测已保存在本机" : "预测已保存"} · ${reviewLabel} 复盘`, `${record.cloudState === "local" ? "Saved locally" : "Saved"} · Review on ${reviewLabel}`)}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <input
          type="date" aria-label={tr(lang, "复盘日期", "Review date")}
          value={dateInputValue(record.reviewAt)} min={dateInputValue(now)}
          onChange={(e) => onReviewDate(record.id, e.target.value)}
          className="min-w-0 max-w-full rounded-md border border-[var(--border)] bg-transparent px-2 text-xs"
        />
        <button type="button" onClick={onOpenRecords} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1.5 text-white transition-opacity hover:opacity-90">
          <FileClock size={13} />{tr(lang, "打开复盘", "Open records")}
        </button>
        <button type="button" onClick={() => downloadCalendarReminder(record, lang)} className="action-icon" title={tr(lang, "加入日历", "Add to calendar")} aria-label={tr(lang, "加入日历", "Add to calendar")}>
          <CalendarPlus size={16} />
        </button>
        {!loggedIn && (
          <button type="button" onClick={onLogin} className="rounded-lg px-2.5 py-1.5 text-brand transition-colors hover:bg-brand-soft">
            {tr(lang, "登录同步", "Sign in to sync")}
          </button>
        )}
      </div>
    </div>
  );
}

function AnswerFeedback({ lang, kind }: { lang: Lang; kind: QuestionKind }) {
  const [value, setValue] = useState<"helpful" | "needs_work" | null>(null);
  if (value) return <p className="mt-3 text-[11px] text-zinc-400">{tr(lang, "收到，这会帮助建联持续改进。", "Thanks. This helps Jianlian improve.")}</p>;
  const choose = (next: "helpful" | "needs_work") => { setValue(next); trackProductEvent("answer_feedback", { value: next, kind }); };
  return (
    <div className="mt-4 flex items-center gap-2 text-[11px] text-zinc-400">
      <span>{tr(lang, "这次回答有帮助吗？", "Was this useful?")}</span>
      <button type="button" onClick={() => choose("helpful")} className="rounded-md border border-zinc-200 px-2 py-1 text-zinc-500 hover:border-emerald-300 hover:text-emerald-600 dark:border-zinc-700">{tr(lang, "有帮助", "Helpful")}</button>
      <button type="button" onClick={() => choose("needs_work")} className="rounded-md border border-zinc-200 px-2 py-1 text-zinc-500 hover:border-amber-300 hover:text-amber-600 dark:border-zinc-700">{tr(lang, "需改进", "Needs work")}</button>
    </div>
  );
}

function ThinkingBlock({ active, lang }: { active: boolean; lang: Lang }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:hover:text-zinc-300">
        {active ? (
          <span className="flex gap-1">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
          </span>
        ) : <span>💭</span>}
        <span>{active ? tr(lang, "正在推演…", "Simulating…") : tr(lang, "思考过程", "Thinking")}</span>
        <span className="ml-auto text-[11px] text-zinc-400">{open ? tr(lang, "收起", "Collapse") : tr(lang, "展开", "Expand")}</span>
      </button>
      {open && (
        <div className="border-t border-zinc-200/80 px-3.5 py-3 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          {active ? tr(lang, "正在整理关键变量、可能路径和风险信号…", "Organizing key variables, possible paths, and risk signals…") : tr(lang, "过程明细已隐藏,避免展示模型内部推理或服务端调度信息。", "Process details are hidden to avoid exposing internal reasoning or server scheduling.")}
        </div>
      )}
    </div>
  );
}

function WaitingCue({ kind, phase, lang }: { kind: QuestionKind; phase: "start" | "conclusion"; lang: Lang }) {
  const cues = kind === "future" ? WAITING_CUES.future[phase][lang] : WAITING_CUES.normal[lang];
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setIndex((n) => (n + 1) % cues.length), 2400);
    return () => window.clearInterval(id);
  }, [cues.length, kind, phase]);
  return (
    <div className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
      <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />{cues[index]}
    </div>
  );
}

function ThinkingElapsed({ startedAt, lang }: { startedAt?: number; lang: Lang }) {
  const [seconds, setSeconds] = useState(() => (startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0));
  useEffect(() => {
    const update = () => setSeconds(startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0);
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return (
    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
      <LoaderCircle size={14} className="animate-spin text-brand" />
      <span>{tr(lang, "建联推演中", "Jianlian is working")}</span>
      <span className="ml-auto tabular-nums text-zinc-400" aria-label={`${seconds} seconds`}>{seconds} {tr(lang, "秒", "s")}</span>
    </div>
  );
}

function PersonaDropdown({ value, onChange, disabled, lang }: { value: string; onChange: (id: string) => void; disabled: boolean; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cur = getPersona(value);
  const listboxId = useId();
  const nameOf = (p: (typeof PERSONAS)[number]) => (lang === "en" ? p.en ?? p.label : p.label);
  const hintOf = (p: (typeof PERSONAS)[number]) => (lang === "zh" ? p.hint : PERSONA_HINTS_EN[p.id]);

  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  return (
    <div ref={ref} className="relative shrink-0" onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
      <button
        type="button" disabled={disabled} onClick={() => setOpen((o) => !o)}
        title={tr(lang, "用某位大咖的思维方式分析", "Analyze through an expert's mind")}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listboxId}
        className={`flex min-h-11 items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 sm:min-h-9 sm:px-2.5 ${
          value ? "bg-brand-soft text-brand hover:opacity-80" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
        }`}
      >
        <span>🎭</span>
        <span className="max-w-[5rem] truncate">{value ? nameOf(cur) : tr(lang, "大咖视角", "Experts")}</span>
        <ChevronDown size={12} strokeWidth={2.5} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={listboxId} role="listbox" className="absolute bottom-full right-0 mb-2 max-h-[min(22rem,55vh)] w-[min(14rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          {PERSONAS.map((p) => (
            <button
              key={p.id || "default"} type="button" role="option" aria-selected={p.id === value}
              onClick={() => { onChange(p.id); setOpen(false); }}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 ${p.id === value ? "bg-brand-soft" : ""}`}
            >
              <span className={`text-[13px] font-medium ${p.id === value ? "text-brand" : "text-zinc-700 dark:text-zinc-200"}`}>{nameOf(p)}</span>
              {hintOf(p) && <span className="shrink-0 text-[10px] text-zinc-400">{hintOf(p)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MicButton({ disabled, lang, onText }: { disabled: boolean; lang: Lang; onText: (t: string) => void }) {
  const supported = useSyncExternalStore(subscribeSpeechSupport, getSpeechSupport, noSpeechSupport);
  const [listening, setListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);
  if (!supported) return null;

  function toggle() {
    if (listening) { recRef.current?.stop(); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = lang === "en" ? "en-US" : "zh-CN";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      onText((finalText + interim).trim());
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  }

  return (
    <button
      type="button" onClick={toggle} disabled={disabled}
      aria-label={tr(lang, "语音输入", "Voice input")}
      title={listening ? tr(lang, "停止语音输入", "Stop voice input") : tr(lang, "语音输入", "Voice input")}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-40 sm:h-9 sm:w-9 ${
        listening ? "animate-pulse bg-rose-500 text-white" : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
      }`}
    >
      <Mic size={18} />
    </button>
  );
}

function AuthModal({ open, onClose, lang }: { open: boolean; onClose: () => void; lang: Lang }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const dialogRef = useDialogFocus(open, onClose);
  if (!open) return null;

  const closeReset = () => { setStep("email"); setCode(""); setErr(""); onClose(); };

  const sendCode = async () => {
    if (!email.includes("@")) { setErr(tr(lang, "请输入有效邮箱", "Enter a valid email")); return; }
    setLoading(true); setErr("");
    const { error } = await supabase.auth.signInWithOtp({ email });
    setLoading(false);
    if (error) {
      const msg = error.message || "";
      setErr(/rate limit|too many/i.test(msg)
        ? tr(lang, "发送太频繁,请一分钟后再试。", "Too many attempts. Please wait a minute and retry.")
        : /invalid/i.test(msg)
          ? tr(lang, "邮箱格式无效,请检查后重试。", "Invalid email address.")
          : tr(lang, "验证码发送失败,请稍后重试。", "Failed to send the code. Please retry."));
    } else { setCode(""); setStep("code"); }
  };

  const verify = async () => {
    const token = code.trim();
    if (token.length < 6) { setErr(tr(lang, "请输入 6 位验证码", "Enter the 6-digit code")); return; }
    setLoading(true); setErr("");
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
    setLoading(false);
    if (error) setErr(tr(lang, "验证码错误或已过期,请重试", "Invalid or expired code"));
    else closeReset();
  };

  return (
    <div onClick={closeReset} role="dialog" aria-modal="true" aria-labelledby="auth-title" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[color-mix(in_srgb,var(--foreground)_28%,transparent)] p-4 backdrop-blur-sm">
      <div ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="max-h-[min(34rem,calc(100dvh-2rem))] w-full max-w-sm overflow-y-auto rounded-[1.6rem] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_24px_70px_-28px_rgba(20,32,28,0.5)]">
        <h3 id="auth-title" className="text-lg font-semibold">{tr(lang, "登录 / 注册", "Sign in")}</h3>
        <p className="mt-1 text-xs text-zinc-500">
          {step === "email"
            ? tr(lang, "可以匿名使用。登录后会云端同步对话和预测复盘记录，便于跨设备继续。", "Anonymous use is available. Sign in to sync conversations and prediction records.")
            : tr(lang, `验证码已发到 ${email},填进来即可登录。`, `Code sent to ${email}. Enter it to sign in.`)}
        </p>
        {step === "email" ? (
          <>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendCode()} placeholder={tr(lang, "你的邮箱", "you@example.com")} className="mt-4 w-full rounded-xl border border-black/[0.1] bg-transparent px-3 py-2.5 text-[15px] outline-none transition-colors focus:border-brand dark:border-white/15" />
            {err && <p className="mt-2 text-xs text-rose-500">{err}</p>}
            <button onClick={sendCode} disabled={loading} className="mt-3 w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:bg-brand-hover disabled:opacity-50">
              {loading ? tr(lang, "发送中…", "Sending…") : tr(lang, "发送验证码", "Send code")}
            </button>
          </>
        ) : (
          <>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} onKeyDown={(e) => e.key === "Enter" && verify()} placeholder={tr(lang, "6 位验证码", "6-digit code")} className="mt-4 w-full rounded-xl border border-black/[0.1] bg-transparent px-3 py-2.5 text-center text-lg tracking-[0.4em] outline-none transition-colors focus:border-brand dark:border-white/15" />
            {err && <p className="mt-2 text-xs text-rose-500">{err}</p>}
            <button onClick={verify} disabled={loading} className="mt-3 w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:bg-brand-hover disabled:opacity-50">
              {loading ? tr(lang, "验证中…", "Verifying…") : tr(lang, "验证并登录", "Verify & sign in")}
            </button>
            <div className="mt-3 flex items-center justify-between text-xs text-zinc-400">
              <button onClick={() => { setStep("email"); setErr(""); }} className="transition-colors hover:text-zinc-600">{tr(lang, "← 换邮箱", "← Change email")}</button>
              <button onClick={sendCode} disabled={loading} className="transition-colors hover:text-zinc-600 disabled:opacity-50">{tr(lang, "重新发送", "Resend code")}</button>
            </div>
          </>
        )}
        <button onClick={closeReset} aria-label={tr(lang, "取消登录", "Cancel sign in")} className="mt-3 w-full text-center text-xs text-zinc-400 transition-colors hover:text-zinc-600">
          {tr(lang, "取消", "Cancel")}
        </button>
      </div>
    </div>
  );
}

function ConversationList({
  convs, currentId, onSelect, onRemove, records, onVerdict, onDeleteRecord, onOpenRecord,
  onReviewDate, loggedIn, onSyncLocal, syncNotice, syncing, initialTab, onClose, lang,
}: {
  convs: ConvRow[]; currentId: string | null; onSelect: (id: string) => void; onRemove: (id: string) => void;
  records: MemRecord[]; onVerdict: (id: string, v: Verdict) => void; onDeleteRecord: (id: string) => void;
  onOpenRecord: (r: MemRecord) => void; onReviewDate: (id: string, value: string) => void;
  loggedIn: boolean; onSyncLocal: (id: string) => void; syncNotice: string; syncing: boolean;
  initialTab: "chats" | "records"; onClose: () => void; lang: Lang;
}) {
  const [tab, setTab] = useState<"chats" | "records">(initialTab);
  const dialogRef = useDialogFocus(true, onClose);
  const now = useNow();
  const due = dueReviewRecords(records, now);
  const sortedRecords = sortRecordsForReview(records, now);
  const resolved = records.filter((r) => r.verdict !== "pending");
  const score = resolved.reduce((s, r) => s + (r.verdict === "hit" ? 1 : r.verdict === "partial" ? 0.5 : 0), 0);
  const rate = resolved.length ? Math.round((score / resolved.length) * 100) : null;
  const tabBtn = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${active ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"}`;

  return (
    <div onClick={onClose} role="dialog" aria-modal="true" aria-label={tr(lang, "历史和预测记录", "History and predictions")} className="fixed inset-0 z-40 bg-[color-mix(in_srgb,var(--foreground)_28%,transparent)] backdrop-blur-sm">
      <div ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="absolute left-0 top-0 flex h-full w-96 max-w-[88vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-[0_24px_80px_-32px_rgba(20,32,28,0.55)]">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-3 py-2.5 dark:border-white/10">
          <div className="flex gap-1">
            <button onClick={() => setTab("chats")} className={tabBtn(tab === "chats")}>{tr(lang, "对话", "Chats")}</button>
            <button onClick={() => setTab("records")} className={tabBtn(tab === "records")}>{tr(lang, "预测记录", "Predictions")}{records.length ? ` ${records.length}` : ""}</button>
          </div>
          <button onClick={onClose} aria-label={tr(lang, "关闭", "Close")} className="flex h-10 w-10 items-center justify-center text-zinc-400 transition-colors hover:text-zinc-600">✕</button>
        </div>

        {tab === "chats" ? (
          <div className="flex-1 overflow-y-auto p-2">
            {syncNotice && <p role="status" className="px-3 py-2 text-xs text-zinc-500">{syncNotice}</p>}
            {!loggedIn && convs.length === 0 ? (
              <div className="px-3 py-8 text-center text-sm text-zinc-500">
                <p>{tr(lang, "还没有本机对话。新对话会保存在当前浏览器。", "No cloud history yet. Anonymous chats are not synced.")}</p>
                <p className="mt-2 text-xs text-zinc-400">{tr(lang, "登录后可跨设备同步对话和预测复盘记录。", "Sign in to sync conversations and prediction records across devices.")}</p>
              </div>
            ) : convs.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-zinc-400">{tr(lang, "还没有历史会话", "No conversations yet")}</p>
            ) : convs.map((c) => (
              <div key={c.id} className={`group flex items-center gap-1 rounded-lg px-2 ${c.id === currentId ? "bg-brand-soft" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}>
                <button onClick={() => onSelect(c.id)} className="flex-1 truncate py-2 text-left text-sm text-zinc-700 dark:text-zinc-200">
                  {c.id.startsWith("local-") ? tr(lang, "本机 · ", "Local · ") : ""}{c.title || tr(lang, "未命名", "Untitled")}
                </button>
                {loggedIn && c.id.startsWith("local-") && (
                  <button type="button" onClick={() => onSyncLocal(c.id)} disabled={syncing} title={tr(lang, "同步这段本机对话", "Sync this local chat")} aria-label={tr(lang, "同步这段本机对话", "Sync this local chat")} className="flex h-10 w-10 shrink-0 items-center justify-center text-zinc-400 disabled:opacity-40">
                    <CloudUpload size={16} />
                  </button>
                )}
                <button onClick={() => onRemove(c.id)} aria-label={tr(lang, "删除会话", "Delete conversation")} title={tr(lang, "删除", "Delete")} className="flex h-10 w-10 shrink-0 items-center justify-center text-zinc-400 transition-colors hover:text-rose-500 sm:opacity-0 sm:group-hover:opacity-100">🗑</button>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-3 py-3">
            <p className="px-1 pb-2 text-xs text-zinc-500">
              {tr(lang, `${records.length} 条推演 · 已结算 ${resolved.length} 条`, `${records.length} predictions · ${resolved.length} reviewed`)}
              {rate !== null ? ` · ${tr(lang, "命中率", "Hit rate")} ${rate}%` : ""}
              {due.length ? tr(lang, ` · ${due.length} 条待复盘`, ` · ${due.length} due`) : ""}
            </p>
            {records.length === 0 ? (
              <p className="py-10 text-center text-sm text-zinc-500">
                {tr(lang, "还没有预测记录。每次推演会自动存档到当前浏览器,之后回来标命中/落空,就能积累一份可被现实检验的预测记录。", "No prediction records yet. Future projections are saved in this browser so you can review them later.")}
              </p>
            ) : (
              <div className="space-y-3">
                {sortedRecords.map((r) => (
                  <div key={r.id} className={`rounded-xl border p-3 ${r.verdict === "pending" && r.reviewAt <= now ? "border-partial/40 bg-amber-50/70 dark:bg-amber-950/20" : "border-zinc-200/80 dark:border-zinc-800"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs text-zinc-400">{r.question}</span>
                      <button onClick={() => onDeleteRecord(r.id)} aria-label={tr(lang, "删除预测记录", "Delete prediction")} className="shrink-0 text-xs text-zinc-400 hover:text-rose-500">{tr(lang, "删除", "Delete")}</button>
                    </div>
                    <p className="mt-1 text-sm font-medium leading-snug">{r.headline}</p>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      {fmtDate(r.createdAt, lang)} {tr(lang, "推演", "projected")} · {tr(lang, "建议", "review around")} {fmtDate(r.reviewAt, lang)}{tr(lang, " 复查", "")}
                      {r.horizon ? ` · ${r.horizon}` : ""}
                      {r.verdict === "pending" && r.reviewAt <= now ? tr(lang, " · 已到期", " · due now") : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <input type="date" aria-label={tr(lang, "复盘日期", "Review date")} value={dateInputValue(r.reviewAt)} min={dateInputValue(now)} onChange={(e) => onReviewDate(r.id, e.target.value)} className="max-w-full rounded-md border border-[var(--border)] bg-transparent px-1 text-xs" />
                      <button type="button" onClick={() => onOpenRecord(r)} className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand hover:opacity-80">{tr(lang, "查看原文", "View answer")}</button>
                      {VERDICTS.map((v) => (
                        <button
                          key={v.key} onClick={() => onVerdict(r.id, v.key)} aria-pressed={r.verdict === v.key}
                          className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${r.verdict === v.key ? v.activeCls : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"}`}
                        >
                          {tr(lang, v.zh, v.en)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function FutureSimulatorApp({
  onSwitchToZiwei,
}: {
  onSwitchToZiwei?: () => void;
}) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState(DEFAULT_MODEL_ID);
  const [persona, setPersona] = useState(DEFAULT_PERSONA);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [lang, setLang] = useState<Lang>("zh");
  const [records, setRecords] = useState<MemRecord[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [currentConvId, setCurrentConvId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConvRow[]>([]);
  const [localChats, setLocalChats] = useState<LocalChat[]>([]);
  const [localChatId, setLocalChatId] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState("");
  const [cloudWarning, setCloudWarning] = useState("");
  const [pendingCount, setPendingCount] = useState(0);
  const [savingPending, setSavingPending] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [showConvs, setShowConvs] = useState(false);
  const [convsInitialTab, setConvsInitialTab] = useState<"chats" | "records">("chats");

  const prefsLoadedRef = useRef(false);
  const authOwner = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const mobileTextareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestEpoch = useRef(0);
  const activeAssistant = useRef<string | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const now = useNow();
  const viewportHeight = useVisualViewportHeight();
  const validRecords = records.filter(isReviewablePrediction);
  const dueRecords = dueReviewRecords(validRecords, now);
  const t = UI[lang];

  useEffect(() => {
    if (!supabaseEnabled) return;
    const applySession = (next: Session | null) => {
      const owner = next?.user.id ?? null;
      if (owner !== authOwner.current) {
        requestEpoch.current++;
        abortRef.current?.abort();
        abortRef.current = null;
        activeAssistant.current = null;
        clearTimeout(retryTimer.current);
        setLoading(false);
        setMessages([]);
        setLocalChatId(null);
        setConversations([]);
        setCurrentConvId(null);
        setRecords(loadStoredRecords(owner));
        setCloudWarning("");
        setPendingCount(owner ? pendingMessages(owner).length : 0);
        setSavingPending(false);
        authOwner.current = owner;
      }
      setSession(next);
      setAnalyticsUserId(owner ?? undefined);
    };
    supabase.auth.getSession().then(({ data }) => applySession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => applySession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const refreshStartedAt = Date.now();
    listConversations().then((rows) => { if (!cancelled) setConversations(rows); });
    listRecords().then((rows) => {
      if (cancelled) return;
      setRecords((cur) => reconcileCloudRecords(cur, rows.map(cloudToMem), refreshStartedAt).sort((a, b) => b.createdAt - a.createdAt));
    }).catch(() => {
      if (!cancelled) setStorageWarning(tr(lang, "云端预测记录刷新失败，本机副本已保留。", "Could not refresh cloud predictions. Your local copy is kept."));
    });
    return () => { cancelled = true; };
  }, [session, lang]);

  function persistLocal(update: (latest: LocalChat[]) => LocalChat[]) {
    try { setLocalChats(updateLocalChats(update)); setStorageWarning(""); }
    catch {
      setLocalChats(readLocalChats());
      setStorageWarning(tr(lang, "本机历史保存失败，请保留当前页面，浏览器存储可能已满。", "Local history could not be saved. Keep this page open; browser storage may be full."));
    }
  }

  async function persistCloud(entry: PendingMessage) {
    const durable = queueMessage(entry);
    const saved = await deliverMessage(entry);
    if (authOwner.current !== entry.owner) return;
    const remaining = pendingMessages(entry.owner).length;
    setPendingCount(remaining);
    if (!remaining) setCloudWarning("");
    if (!saved) {
      setCloudWarning(durable
        ? tr(lang, "云端保存尚未完成，已保留本机副本，请重试保存。", "Cloud save is incomplete. A local copy is kept; retry saving.")
        : tr(lang, "云端和本机保存均失败，请保留当前页面并重试保存。", "Cloud and local saving failed. Keep this page open and retry saving."));
    }
  }

  async function retryPendingSaves() {
    const owner = authOwner.current;
    if (!owner || savingPending) return;
    setSavingPending(true);
    for (const entry of pendingMessages(owner)) {
      if (authOwner.current !== owner) break;
      await deliverMessage(entry);
    }
    if (authOwner.current !== owner) return;
    const remaining = pendingMessages(owner).length;
    setPendingCount(remaining);
    setCloudWarning(remaining ? tr(lang, "云端保存仍未完成，副本已保留，可再次重试。", "Cloud save is still incomplete. Your copy is kept for retry.") : "");
    setSavingPending(false);
    void listConversations().then((rows) => { if (authOwner.current === owner) setConversations(rows); });
  }

  useEffect(() => {
    const refresh = (e: StorageEvent) => {
      if (e.key === LOCAL_CHATS_KEY) setLocalChats(readLocalChats());
      const owner = authOwner.current;
      setPendingCount(owner ? pendingMessages(owner).length : 0);
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  useEffect(() => {
    if (!localChatId || !messages.length) return;
    const snapshot = messages.map((m) =>
      m.id === activeAssistant.current ? { ...m, error: tr(lang, "回答尚未完成，请重试。", "Answer was interrupted. Please retry.") } : m,
    );
    const save = () => persistLocal((latest) => upsertLocalChat(latest, localChatId, snapshot));
    const timer = setTimeout(save, loading ? 400 : 0);
    window.addEventListener("pagehide", save);
    return () => { clearTimeout(timer); window.removeEventListener("pagehide", save); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, localChatId, session, loading]);

  useEffect(() => { trackProductEvent("page_view", { initial_mode: "future" }); }, []);
  useEffect(() => { if (dueRecords.length) trackProductEvent("due_review_shown", { count: dueRecords.length }); }, [dueRecords.length]);

  useEffect(() => {
    const el = mainRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => {
    const el = mobileTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const savedModel = localStorage.getItem("fs_model");
        if (savedModel && PUBLIC_MODEL_OPTIONS.some((m) => m.id === savedModel)) setModel(savedModel);
        const urlLang = new URLSearchParams(window.location.search).get("lang");
        const savedLang = localStorage.getItem("fs_lang");
        if (urlLang === "en" || urlLang === "zh") setLang(urlLang);
        else if (savedLang === "en" || savedLang === "zh") setLang(savedLang);
        const savedPersona = localStorage.getItem("fs_persona");
        if (savedPersona !== null && PERSONAS.some((p) => p.id === savedPersona)) setPersona(savedPersona);
        if (!authOwner.current) setRecords(loadStoredRecords(null));
        setLocalChats(readLocalChats());
      } catch { /* ignore */ } finally { prefsLoadedRef.current = true; }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    if (prefsLoadedRef.current) saveLocal("fs_lang", lang);
  }, [lang]);
  useEffect(() => { if (prefsLoadedRef.current) saveLocal(recordsStorageKey(session?.user.id ?? null), JSON.stringify(records)); }, [records, session?.user.id]);
  useEffect(() => { if (prefsLoadedRef.current) saveLocal("fs_model", model); }, [model]);
  useEffect(() => { if (prefsLoadedRef.current) saveLocal("fs_persona", persona); }, [persona]);

  function stop() {
    requestEpoch.current += 1;
    clearTimeout(retryTimer.current);
    if (abortRef.current) trackProductEvent("question_stop", { mode: "future", model });
    abortRef.current?.abort();
    abortRef.current = null;
    const stopped = messages.map((m) =>
      m.id === activeAssistant.current ? { ...m, error: tr(lang, "已停止生成，回答尚未完成。", "Generation stopped before completion.") } : m,
    );
    if (activeAssistant.current) setMessages(stopped);
    if (localChatId && stopped.length) persistLocal((latest) => upsertLocalChat(latest, localChatId, stopped));
    activeAssistant.current = null;
    setLoading(false);
  }

  function newChat() {
    stop();
    setMessages([]);
    setCurrentConvId(null);
    setLocalChatId(null);
    try { localStorage.removeItem("fs_messages"); } catch { /* ignore */ }
  }

  async function openConv(id: string) {
    stop();
    const epoch = requestEpoch.current;
    if (id.startsWith("local-")) {
      const chat = readLocalChats().find((c) => c.id === id);
      if (chat) {
        setMessages(chat.messages.map((m) => ({ ...m, id: m.id || clientMessageId(), record: records.find((r) => r.body === m.content) })));
        setLocalChatId(id); setCurrentConvId(null); setShowConvs(false);
      }
      return;
    }
    const owner = authOwner.current;
    const msgs = await loadMessages(id);
    if (epoch !== requestEpoch.current) return;
    const merged = new Map(msgs.map((m, i) => [m.id || `loaded-${i}`, m]));
    if (owner) for (const entry of pendingMessages(owner)) if (entry.conversationId === id) merged.set(entry.message.id, entry.message);
    setMessages([...merged.values()].sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "")).map((m) => ({
      id: m.id || clientMessageId(), role: m.role as Msg["role"], content: m.content, intent: m.intent,
    })));
    setCurrentConvId(id); setLocalChatId(null); setShowConvs(false);
  }

  async function removeConv(id: string) {
    if (!window.confirm(tr(lang, "删除这段对话?删除后无法恢复。", "Delete this conversation? This cannot be undone."))) return;
    if (id.startsWith("local-")) {
      if (localChatId === id) stop();
      persistLocal((latest) => latest.filter((c) => c.id !== id));
      if (localChatId === id) { setLocalChatId(null); setMessages([]); }
      return;
    }
    const owner = authOwner.current;
    if (!owner) return;
    const ok = await deleteConversationWithPending(owner, id);
    if (authOwner.current !== owner) return;
    if (!ok) { setCloudWarning(tr(lang, "会话删除未完成，请重试。", "Conversation deletion did not complete. Please retry.")); return; }
    setPendingCount(pendingMessages(owner).length);
    setConversations((cs) => cs.filter((c) => c.id !== id));
    if (id === currentConvId) newChat();
  }

  async function setVerdict(id: string, verdict: Verdict) {
    setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, verdict } : r)));
    if (session) await updateRecordVerdict(id, verdict);
    trackProductEvent("prediction_verdict", { verdict });
  }

  async function deleteRecord(id: string) {
    if (!window.confirm(tr(lang, "删除这条预测记录?", "Delete this prediction record?"))) return;
    setRecords((rs) => rs.filter((r) => r.id !== id));
    if (session) await deleteCloudRecord(id);
  }

  function openRecord(record: MemRecord) {
    stop();
    setCurrentConvId(null); setLocalChatId(null);
    setMessages([
      { id: clientMessageId(), role: "user", content: record.question },
      { id: clientMessageId(), role: "assistant", content: record.body || `结论：${record.headline}`, record },
    ]);
    setShowConvs(false);
  }

  async function changeReviewDate(id: string, value: string) {
    const reviewAt = parseReviewDate(value);
    if (reviewAt === null) return;
    if (session && !(await updateReviewDate(id, reviewAt))) {
      setStorageWarning(tr(lang, "复盘日期同步失败，请重试。", "Review date could not be synced. Please retry."));
      return;
    }
    setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, reviewAt } : r)));
    setMessages((ms) => ms.map((m) => (m.record?.id === id ? { ...m, record: { ...m.record, reviewAt } } : m)));
  }

  async function importLocalChat(id: string) {
    if (localChatId === id) stop();
    const chat = readLocalChats().find((c) => c.id === id);
    if (!session || !chat || syncing) return;
    setSyncing(true);
    const owner = session.user.id;
    try {
      const ok = await syncLocalChat(owner, chat);
      if (authOwner.current !== owner) return;
      setSyncNotice(ok ? tr(lang, "已同步，保留本机副本。", "Synced. The local copy is kept.") : tr(lang, "同步失败，本机副本仍在，请稍后重试。", "Sync failed. Your local copy is safe; retry later."));
      if (ok) {
        const rows = await listConversations();
        if (authOwner.current === owner) setConversations(rows);
      }
    } catch { setSyncNotice(tr(lang, "同步失败，请稍后重试。", "Sync failed. Retry later.")); }
    finally { setSyncing(false); }
  }

  const openRecords = () => { setConvsInitialTab("records"); setShowConvs(true); };

  function retry() {
    if (loading) return;
    let base = [...messages];
    if (base.length && base[base.length - 1].role === "assistant") base = base.slice(0, -1);
    if (!base.length || base[base.length - 1].role !== "user") return;
    send(base[base.length - 1].content, base.slice(0, -1));
  }

  async function send(text: string, baseOverride?: Msg[], attempt = 0) {
    const q = text.trim();
    if (!q || abortRef.current) return;
    const lengthError = questionLengthError(q, lang);
    if (lengthError) { setInput(text); setStorageWarning(lengthError); return; }

    const epoch = ++requestEpoch.current;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const isCurrent = () => requestEpoch.current === epoch && !ctrl.signal.aborted;
    const base = baseOverride ?? messages;
    let questionKind = resolveQuestion([...base, { role: "user", content: q }]).kind;
    const questionStartedAt = Date.now();
    const assistantId = clientMessageId();
    activeAssistant.current = assistantId;
    const updateAssistant = (patch: Partial<Msg>) =>
      setMessages((ms) => (isCurrent() ? ms.map((m) => (m.id === assistantId ? { ...m, ...patch } : m)) : ms));

    let firstTextTracked = false;
    if (attempt === 0) trackProductEvent("question_submit", { mode: "future", model, kind: questionKind });

    const history: Msg[] = [...base, { id: clientMessageId(), role: "user", content: q, created_at: new Date(questionStartedAt).toISOString() }];
    setMessages([...history, { id: assistantId, role: "assistant", content: "", startedAt: questionStartedAt, created_at: new Date(questionStartedAt + 1).toISOString(), thinking: "", intent: questionKind }]);
    setInput(""); setLoading(true);
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ block: "end" }), 0);

    const uid = localChatId ? undefined : session?.user.id;
    if (!uid && !localChatId) setLocalChatId(`local-${crypto.randomUUID()}`);
    const convId = currentConvId || (uid ? crypto.randomUUID() : null);
    const conversationTitle = currentConvId ? undefined : q;
    if (uid && convId) setCurrentConvId(convId);

    let didTimeout = false, gotData = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const armWatchdog = (ms = questionKind === "future" ? 180_000 : 75_000) => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => { didTimeout = true; ctrl.abort(); }, ms);
    };
    armWatchdog();

    try {
      if (uid && convId) {
        await persistCloud({
          owner: uid, conversationId: convId, title: conversationTitle,
          message: { id: history[history.length - 1].id!, role: "user", content: q, created_at: new Date(questionStartedAt).toISOString() },
        });
        void listConversations().then((rows) => { if (isCurrent()) setConversations(rows); });
      }
      if (!isCurrent()) return;

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, persona, lang, sessionId: analyticsSessionId(), conversationId: convId, messages: modelHistory(history) }),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const validationText = res.status === 400 ? (await res.text()).slice(0, 180) : "";
        const errText = validationText || (res.status === 429 ? tr(lang, "请求太频繁了,休息几秒再试。", "Too many requests. Please wait a few seconds and retry.") : publicErrorText(questionKind, lang));
        updateAssistant({ content: "", error: errText, searches: [] });
        trackProductEvent("question_error", { mode: "future", model, kind: questionKind, status: res.status });
        return;
      }

      const reader = res.body.getReader(), decoder = new TextDecoder();
      let buffer = "", accTextRaw = "", accThinkingRaw = "", accText = "", accThinking = "";
      let accSearches: string[] = [], completionMeta: Record<string, unknown> = {};
      let streamError: string | undefined, completed = false, dirty = false;
      let validatedHeader: ResultHeader | null = null;

      const flush = () => {
        dirty = false;
        const parsed = questionKind === "future" ? parseAnswer(accText) : null;
        const content = parsed?.header && !validatedHeader
          ? `\`\`\`future\n${JSON.stringify({ ...parsed.header, sources: [] }, null, 2)}\n\`\`\`\n\n${parsed.body}`
          : accText;
        updateAssistant({ content, thinking: accThinking, searches: accSearches, error: streamError, intent: questionKind });
      };
      const scheduleFlush = () => {
        dirty = true;
        if (flushTimer) return;
        flushTimer = setTimeout(() => { flushTimer = undefined; if (dirty) flush(); }, STREAM_FLUSH_MS);
      };

      const apply = (line: string) => {
        if (!isCurrent() || streamError || !line.trim()) return;
        let evt: { type: string; text?: string; data?: ResultHeader; meta?: Record<string, unknown> };
        try { evt = JSON.parse(line); } catch { return; }
        if (evt.type === "intent" && (evt.text === "normal" || evt.text === "future")) {
          questionKind = evt.text;
          updateAssistant({ intent: questionKind });
          armWatchdog(questionKind === "future" ? 180_000 : 75_000);
        } else if (evt.type === "thinking") {
          accThinkingRaw += evt.text || "";
          accThinking = sanitizeStreamingText(accThinkingRaw);
          gotData = true;
        } else if (evt.type === "text" || evt.type === "text_replace") {
          if (evt.type === "text_replace") { accTextRaw = evt.text || ""; validatedHeader = null; completed = false; }
          else accTextRaw += evt.text || "";
          accText = sanitizeStreamingText(accTextRaw);
          gotData = true;
          if (!firstTextTracked && (evt.text || "").trim()) {
            firstTextTracked = true;
            trackProductEvent("question_first_text", { mode: "future", model, kind: questionKind, duration_ms: Date.now() - questionStartedAt, conversation_id: convId });
          }
        } else if (evt.type === "result" && evt.data?.headline) {
          validatedHeader = normalizeResultHeader(evt.data);
          if (!parseAnswer(accTextRaw).header) {
            accTextRaw = `\`\`\`future\n${JSON.stringify(evt.data, null, 2)}\n\`\`\`\n\n${accTextRaw}`;
            accText = sanitizeStreamingText(accTextRaw);
          }
          gotData = true;
        } else if (evt.type === "done") {
          completed = true; completionMeta = evt.meta || {};
        } else if (evt.type === "status") {
          const status = normalizeStatus(evt.text || "", questionKind, lang);
          if (status && accSearches[accSearches.length - 1] !== status) accSearches = [...accSearches, status];
        } else if (evt.type === "error") {
          streamError = publicErrorText(questionKind, lang);
        }
        scheduleFlush();
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (!isCurrent()) { await reader.cancel(); return; }
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        for (let idx; (idx = buffer.indexOf("\n")) >= 0;) { apply(buffer.slice(0, idx)); buffer = buffer.slice(idx + 1); }
        if (streamError) { await reader.cancel(); break; }
      }
      if (buffer) apply(buffer);
      if (!isCurrent()) return;
      if (flushTimer) clearTimeout(flushTimer);

      accText = sanitizeAssistantText(accTextRaw);
      accThinking = sanitizeAssistantText(accThinkingRaw);
      if (streamError || hasAssistantFailure(accText) || !accText.trim() || !completed) {
        streamError ||= tr(lang, "没有收到完整回答，请重新尝试。", "No complete answer was received. Please try again.");
        flush();
        trackProductEvent("question_error", { mode: "future", model, kind: questionKind, reason: completed ? "engine" : "incomplete_stream", duration_ms: Date.now() - questionStartedAt });
        return;
      }
      if (questionKind === "future") accText = groundReportAnswer(accText, validatedHeader as ResultHeader | null, lang);
      flush();

      let { header: doneHeader } = parseAnswer(accText);
      if (!doneHeader && questionKind === "future") {
        const repaired = fallbackFutureAnswer(displayMarkdown(accText));
        if (repaired?.header.headline) {
          doneHeader = repaired.header;
          accText = `\`\`\`future\n${JSON.stringify(doneHeader, null, 2)}\n\`\`\`\n\n${accText}`;
          flush();
        }
      }
      if (uid && convId) {
        await persistCloud({
          owner: uid, conversationId: convId, title: conversationTitle,
          message: { id: assistantId, role: "assistant", content: accText, model, persona, intent: questionKind, created_at: new Date().toISOString() },
        });
        void listConversations().then((rows) => { if (isCurrent()) setConversations(rows); });
      }
      if (!isCurrent()) return;

      if (questionKind === "future" && doneHeader?.headline && isReviewablePrediction({ headline: doneHeader.headline, body: accText })) {
        const createdAt = Date.now();
        const rec: MemRecord = {
          id: clientMessageId(), question: q, model, cloudState: uid ? "pending" : "local",
          headline: doneHeader.headline, credibility: doneHeader.credibility, horizon: doneHeader.horizon,
          paths: doneHeader.paths, body: accText, credibilityReason: doneHeader.credibility_reason,
          sources: doneHeader.sources, dataAsOf: doneHeader.data_as_of,
          createdAt, reviewAt: suggestedReviewAt(q, doneHeader.horizon, createdAt), verdict: "pending",
        };
        setRecords((rs) => [rec, ...rs]);
        if (uid) {
          let saved = false;
          try { saved = await saveRecord(uid, rec); } catch { /* keep pending */ }
          if (authOwner.current === uid) {
            if (saved) { rec.cloudState = "synced"; setRecords((rs) => rs.map((r) => (r.id === rec.id ? { ...r, cloudState: "synced" } : r))); }
            else setStorageWarning(tr(lang, "预测记录已保留在本机，云端同步未完成。", "Prediction saved locally; cloud sync did not complete."));
          }
        }
        updateAssistant({ record: rec });
      }

      trackProductEvent("question_complete", {
        mode: "future", model, kind: questionKind, duration_ms: Date.now() - questionStartedAt,
        structured: Boolean(doneHeader?.headline), conversation_id: convId,
        request_id: typeof completionMeta.requestId === "string" ? completionMeta.requestId : null,
        tool_calls: typeof completionMeta.toolCalls === "number" ? completionMeta.toolCalls : null,
      });
    } catch (e) {
      if (requestEpoch.current !== epoch) return;
      if (e instanceof DOMException && e.name === "AbortError") {
        const msg = didTimeout ? tr(lang, "响应超时，请重新尝试。", "Response timed out. Please retry.") : tr(lang, "已停止生成，回答尚未完成。", "Generation stopped before completion.");
        setMessages((ms) => (requestEpoch.current === epoch ? ms.map((m) => (m.id === assistantId ? { ...m, error: msg, ...(didTimeout ? { searches: [] } : {}) } : m)) : ms));
        if (didTimeout) trackProductEvent("question_error", { mode: "future", model, kind: questionKind, reason: "timeout", duration_ms: Date.now() - questionStartedAt });
      } else {
        const isNet = e instanceof TypeError || /fetch|network|load failed|连接|网络|err_/i.test(e instanceof Error ? e.message : String(e));
        if (isNet && !gotData && attempt < 1) {
          updateAssistant({ content: tr(lang, "网络波动，正在自动重试…", "Reconnecting…") });
          retryTimer.current = setTimeout(() => { if (requestEpoch.current === epoch) void send(q, base, attempt + 1); }, 1500);
          return;
        }
        updateAssistant({ error: isNet ? tr(lang, "网络没连上,点重试一般就好。", "Network connection failed. Please retry.") : publicErrorText(questionKind, lang), searches: [] });
        trackProductEvent("question_error", { mode: "future", model, kind: questionKind, reason: isNet ? "network" : "engine", duration_ms: Date.now() - questionStartedAt });
      }
    } finally {
      if (watchdog) clearTimeout(watchdog);
      if (flushTimer) clearTimeout(flushTimer);
      if (requestEpoch.current === epoch) {
        setMessages((ms) => ms.map((m) => (m.id === assistantId ? { ...m, searches: [] } : m)));
        setLoading(false); abortRef.current = null; activeAssistant.current = null;
      }
    }
  }

  const empty = messages.length === 0;
  const activeKind = classifyQuestionKind([...messages].reverse().find((m) => m.role === "user")?.content ?? input);

  return (
    <div className={`jianlian-shell theme-light h-dvh overflow-hidden bg-background text-foreground ${empty ? "is-welcome" : "has-conversation"}`} style={viewportHeight ? { height: viewportHeight } : undefined}>
      <aside className="workspace-sidebar" aria-label={tr(lang, "工作台导航", "Workspace")}>
        <button className="sidebar-brand" onClick={newChat} title={t.backTitle}>
          <span className="brand-mark"><BrandMark size={42} /></span>
          <span className="font-display">{t.brand}<small>{tr(lang, "未来模拟器", "Future simulator")}</small></span>
        </button>
        <button className="sidebar-new" onClick={newChat}><Plus size={17} />{tr(lang, "新对话", "New conversation")}<ArrowUpRight size={14} /></button>
        <nav className="sidebar-nav">
          {onSwitchToZiwei && (
            <button onClick={onSwitchToZiwei}><Compass size={17} />{tr(lang, "紫微命盘", "Ziwei Astrolabe")}</button>
          )}
          <button className="is-active" onClick={newChat} aria-current="page"><MessageSquare size={17} />{tr(lang, "未来推演", "Explore futures")}</button>
          <button onClick={openRecords}><FileClock size={17} />{tr(lang, "预测与复盘", "Prediction journal")}<span className="nav-count">{validRecords.length}</span></button>
          <button onClick={() => { setConvsInitialTab("chats"); setShowConvs(true); }}><History size={17} />{tr(lang, "对话历史", "Conversations")}</button>
        </nav>
        <div className="sidebar-recent">
          <p className="sidebar-label">{tr(lang, "最近的预测", "RECENT PREDICTIONS")}</p>
          {validRecords.length ? validRecords.slice(0, 5).map((r) => (
            <button key={r.id} onClick={() => openRecord(r)} title={r.question}><span />{r.question}</button>
          )) : <p className="sidebar-empty">{tr(lang, "下一个值得记录的判断，\n从你的问题开始。", "Your next question starts here.")}</p>}
        </div>
        {dueRecords.length > 0 && <button className="sidebar-due" onClick={openRecords}><FileClock size={17} /><span>{tr(lang, `${dueRecords.length} 条预测待复盘`, `${dueRecords.length} ready to review`)}</span><ArrowUpRight size={14} /></button>}
        <div className="sidebar-footer">
          <ShieldCheck size={15} />
          <span>{localChatId ? tr(lang, "当前对话保存在本机", "This conversation is saved locally") : session ? tr(lang, "已登录 · 云端同步", "Signed in") : tr(lang, "预测记录保存在本机", "Predictions saved locally")}</span>
          <Link href="/privacy" title={tr(lang, "隐私政策", "Privacy")}><ArrowUpRight size={14} /></Link>
        </div>
      </aside>

      <header className="workspace-header">
        <div className="header-inner flex items-center gap-2">
          <button onClick={newChat} aria-label={tr(lang, "新对话", "New chat")} title={tr(lang, "新对话", "New chat")} className="mobile-new flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-brand-soft hover:text-brand">
            {empty ? <Plus size={18} /> : <ChevronRight className="rotate-180" size={18} />}
          </button>
          <div className="header-context min-w-0 flex-1">
            <h1><span className="mobile-brand"><BrandMark size={24} />{t.brand}<span className="header-divider">/</span></span>{tr(lang, "未来推演", "Explore futures")}</h1>
            <span className="header-caption">{tr(lang, "保持好奇，不急于确定。", "A question. More possibilities.")}</span>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            {onSwitchToZiwei && (
              <button
                onClick={onSwitchToZiwei}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-amber-600/40 bg-amber-50 px-2.5 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300"
              >
                <Compass size={14} />
                {tr(lang, "紫微命盘", "Ziwei")}
              </button>
            )}
            <button className="mobile-records action-icon" onClick={openRecords} title={tr(lang, "预测与复盘", "Prediction journal")} aria-label={tr(lang, "预测与复盘", "Prediction journal")}><FileClock size={18} /></button>
            <button onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))} aria-label={lang === "zh" ? "Switch to English" : "切换到中文"} title="中文 / English" className="hidden h-8 items-center rounded-full border border-[var(--border)] px-2.5 text-[11px] font-medium tracking-wide text-zinc-500 transition-colors hover:border-brand hover:text-brand sm:inline-flex">
              {lang === "zh" ? "中 / EN" : "EN / 中"}
            </button>
            <UserMenu
              lang={lang} email={session?.user.email} dueCount={dueRecords.length} loggedIn={!!session} authEnabled={supabaseEnabled}
              onDue={() => { trackProductEvent("home_entry", { entry: "reviews" }); openRecords(); }}
              onRecords={openRecords}
              onChats={() => { setConvsInitialTab("chats"); setShowConvs(true); }}
              onLogin={() => { setShowLogin(true); trackProductEvent("login_open", { source: "header" }); }}
              onSignOut={() => supabase.auth.signOut()}
            />
          </div>
        </div>
      </header>

      <div className="workspace-stage flex min-h-0 flex-col">
        <main ref={mainRef} className="conversation-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="conversation-content mx-auto flex min-h-full flex-col px-4 py-4 sm:px-6 sm:py-6">
            {empty ? (
              <div className="welcome-intro text-center">
                <Image className="welcome-emblem" src={BRAND_IMAGE} width={112} height={112} sizes="(max-width: 767px) 88px, 112px" alt="建联几何折面标志" priority />
                <p className="welcome-eyebrow"><span />{tr(lang, "建联 · 未来模拟器", "JIANLIAN / FUTURE SIMULATOR")}</p>
                <h2 className="font-display">{tr(lang, "与未来，建一场对话。", "What could tomorrow hold?")}</h2>
                <p className="welcome-subtitle">{tr(lang, "从当下的线索，看见未来的可能。", "Follow today's signals. Explore tomorrow's possibilities.")}</p>
              </div>
            ) : (
              <div className="space-y-5 pb-4" role="log" aria-live="polite" aria-relevant="additions text" aria-busy={loading}>
                {messages.map((m, i) => {
                  const isLast = i === messages.length - 1;
                  const isStreaming = loading && isLast;
                  if (m.role === "user") {
                    return (
                      <div key={m.id ?? i} className="flex justify-end">
                        <div className="max-w-[80%] break-words whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[15px] text-white shadow-[0_8px_22px_-10px_rgba(27,107,93,0.55)]">{m.content}</div>
                      </div>
                    );
                  }
                  const latestStatus = isStreaming && m.searches?.length ? m.searches[m.searches.length - 1] : "";
                  const previousUser = messages[i - 1]?.role === "user" ? messages[i - 1].content : "";
                  const previousKind = answerIntent(m.content, previousUser, m.intent);
                  const failure = m.error || (hasAssistantFailure(m.content) ? publicErrorText(previousKind, lang) : "");
                  if (failure) {
                    return (
                      <div key={m.id ?? i} className="assistant-answer">
                        <div className="answer-byline"><BrandMark size={18} /><span>{t.brand}</span><span className="answer-byline-rule" /></div>
                        <div role="alert" className="border-l-2 border-amber-500/60 py-1 pl-4">
                          <h3 className="flex items-center gap-2 text-base font-medium"><AlertCircle size={18} className="text-amber-400" />{tr(lang, "本次回答未完成", "Answer not completed")}</h3>
                          <p className="mt-2 text-sm text-zinc-400">{failure}</p>
                          {previousKind === "future" && <p className="mt-1 text-xs text-zinc-500">{tr(lang, "未保存为预测记录。", "Not saved as a prediction.")}</p>}
                          {isLast && !loading && <button onClick={retry} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:border-brand hover:text-brand"><RotateCcw size={15} />{tr(lang, "重新尝试", "Try again")}</button>}
                        </div>
                      </div>
                    );
                  }
                  const warning = riskNotice(riskKinds(previousUser), lang);
                  const parsed = previousKind === "future" ? parseAnswer(m.content) : { header: null, body: m.content, awaiting: false };
                  const awaiting = parsed.awaiting && isStreaming;
                  const fallback = !parsed.header && !awaiting && !isStreaming && previousUser && previousKind === "future"
                    ? fallbackFutureAnswer(displayMarkdown(m.content) || m.content.replace(/```/g, ""))
                    : null;
                  const sourceHeader = parsed.header ?? fallback?.header ?? null;
                  const sources = isStreaming ? [] : (parsed.header?.sources ?? []).filter((s) => s.url && isGroundedSource(s.url, parsed.header?.sources));
                  const displayHeader = sourceHeader ? { ...sourceHeader, sources } : null;
                  const renderContent = displayHeader ? (parsed.header ? parsed.body : fallback?.body) ?? "" : m.content;
                  const reportBody = displayHeader ? canonicalReportBody(renderContent, displayHeader.paths, lang) : renderContent;
                  const splitBody = splitPredictionMap(previousKind === "future" ? groundReportSources(reportBody, sources, lang) : reportBody);
                  const safeFollowups = (displayHeader?.followups ?? []).filter((f) => !isUnsafeFollowup(f));
                  const askPath = (p: PathItem) => {
                    trackProductEvent("followup_click", { mode: "future", model, source: "path" });
                    send(tr(lang, `如果走「${p.name}」这条路径${p.summary ? `（${p.summary}）` : ""}，未来 12 个月该盯哪些信号？什么情况会证伪？`, `If the path "${p.name}" plays out${p.summary ? ` (${p.summary})` : ""}, what should I watch in the next 12 months, and what would falsify it?`));
                  };
                  return (
                    <div key={m.id ?? i} className="assistant-answer">
                      <div className="answer-byline"><BrandMark size={18} /><span>{t.brand}</span><span className="answer-byline-rule" /></div>
                      {isStreaming && <ThinkingElapsed startedAt={m.startedAt} lang={lang} />}
                      {isStreaming && m.thinking && !displayHeader && <ThinkingBlock active={!m.content} lang={lang} />}
                      {isStreaming && !m.content && !m.thinking && !latestStatus && <WaitingCue kind={previousKind} phase="start" lang={lang} />}
                      {latestStatus && !displayHeader && (
                        <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />{latestStatus}
                        </div>
                      )}
                      {awaiting && !parsed.header && isStreaming && <WaitingCue kind={previousKind} phase="conclusion" lang={lang} />}
                      {warning && <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">{warning}</div>}
                      {displayHeader && <ResultCard header={displayHeader} lang={lang} onPathAsk={!loading && isLast ? askPath : undefined} />}
                      {splitBody.mapMarkdown && <PredictionMapBlock markdown={splitBody.mapMarkdown} lang={lang} />}
                      {displayHeader && splitBody.body && <CollapsibleBody markdown={splitBody.body} lang={lang} />}
                      {displayHeader && m.record && !loading && (
                        <PredictionCta record={m.record} loggedIn={!!session} lang={lang} onOpenRecords={openRecords} onLogin={() => setShowLogin(true)} onReviewDate={changeReviewDate} />
                      )}
                      {!displayHeader && !awaiting && m.content && (
                        <div className={PROSE_CLS}>
                          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>{displayMarkdown(splitBody.body)}</ReactMarkdown>
                        </div>
                      )}
                      {!isStreaming && m.content && previousUser && <AnswerFeedback lang={lang} kind={previousKind} />}
                      {safeFollowups.length > 0 && isLast && !loading && (
                        <div className="mt-5 space-y-2 border-t border-zinc-200/70 pt-4 dark:border-zinc-800">
                          <p className="text-xs font-medium text-zinc-500">{tr(lang, "顺着这次判断继续", "Continue from this judgment")}</p>
                          <div className="grid gap-2 sm:grid-cols-1">
                            {safeFollowups.map((f, j) => (
                              <button key={j} onClick={() => { trackProductEvent("followup_click", { mode: "future", model, source: "suggestion" }); send(f); }} className="rounded-xl border border-brand/20 bg-brand-soft px-4 py-3 text-left text-sm font-medium text-brand transition-all hover:border-brand">{f}</button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </main>

        <div className="composer-dock shrink-0">
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="composer-form mx-auto px-3 py-2 sm:px-6 sm:py-3">
            <div className="question-composer p-1.5 sm:p-2">
              <div className="flex min-w-0 items-end gap-1.5">
                <textarea
                  ref={mobileTextareaRef} value={input} rows={1} enterKeyHint="send" autoComplete="off"
                  placeholder={t.placeholder} aria-label={tr(lang, "你的问题", "Your question")}
                  onChange={(e) => setInput(e.target.value)}
                  onInput={(e) => { e.currentTarget.style.height = "auto"; e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 140)}px`; }}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input); } }}
                  onFocus={() => window.setTimeout(() => mobileTextareaRef.current?.scrollIntoView({ block: "nearest" }), 80)}
                  className="max-h-36 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-[16px] leading-relaxed outline-none placeholder:text-zinc-400 sm:text-[15px]"
                />
                <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-expanded={showAdvanced} aria-label={tr(lang, "选项", "Options")} className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 lg:hidden ${showAdvanced ? "bg-zinc-100 text-brand dark:bg-zinc-800" : ""}`}>
                  <SlidersHorizontal size={18} className={`transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
                </button>
                {loading ? (
                  <button type="button" onClick={stop} aria-label={tr(lang, "停止生成", "Stop generating")} className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-300 dark:bg-zinc-700 dark:text-zinc-100">
                    <span className="h-3 w-3 rounded-[3px] bg-current" />
                  </button>
                ) : (
                  <button type="submit" disabled={!input.trim()} aria-label={tr(lang, "发送", "Send")} className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white transition-opacity hover:bg-brand-hover disabled:opacity-30">
                    <Send size={16} />
                  </button>
                )}
              </div>
              <div className={`min-w-0 flex-wrap items-center gap-1.5 border-t border-zinc-100 px-1 pt-2 dark:border-zinc-800 ${showAdvanced ? "flex" : "hidden lg:flex"}`}>
                <button type="button" onClick={() => setShowAdvanced((v) => !v)} className="hidden min-h-8 rounded-lg px-2.5 text-xs text-zinc-500 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:inline-flex lg:items-center">
                  <SlidersHorizontal size={14} className="mr-1.5" />{showAdvanced ? tr(lang, "收起", "Hide") : tr(lang, "选项", "Options")}
                </button>
                {showAdvanced && (
                  <>
                    <PersonaDropdown value={persona} onChange={setPersona} disabled={loading} lang={lang} />
                    <button type="button" onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))} className="min-h-8 rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-500 lg:hidden dark:border-zinc-700">{lang === "zh" ? "EN" : "中"}</button>
                  </>
                )}
                <div className="ml-auto flex items-center gap-1"><MicButton disabled={loading} lang={lang} onText={setInput} /></div>
              </div>
            </div>
            <p className="mt-1.5 hidden text-center text-[11px] leading-relaxed text-zinc-400 sm:block">
              {footerDisclaimer(activeKind, lang)}<span className="mx-1">·</span>
              <Link href="/privacy" className="underline underline-offset-2 transition-colors hover:text-brand">{tr(lang, "隐私政策", "Privacy")}</Link>
            </p>
          </form>
          {empty && (
            <div className="question-examples">
              <p>{tr(lang, "从一个好问题开始", "A PLACE TO BEGIN")}<span /></p>
              <div className="example-grid">
                {t.examples.map((example, idx) => {
                  const Icon = [Cpu, GraduationCap, TrendingUp][idx % 3];
                  const labels = lang === "en" ? ["Technology", "Society", "Business"] : ["科技与职业", "教育与社会", "产业与商业"];
                  return <button key={example} onClick={() => send(example)}><span className={`example-category category-${idx}`}><Icon size={16} />{labels[idx % 3]}</span><span className="example-question">{example}<ArrowUpRight size={15} /></span></button>;
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <AuthModal open={showLogin} onClose={() => setShowLogin(false)} lang={lang} />
      {(storageWarning || cloudWarning || pendingCount > 0) && (
        <p role="alert" className="fixed bottom-2 left-4 right-4 z-50 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {storageWarning || cloudWarning || tr(lang, "有对话尚未完成云端保存，本机副本已保留。", "Some cloud messages still need saving. Your local copy is kept.")}
          {session && pendingCount > 0 && (
            <button className="ml-3 underline disabled:opacity-50" disabled={savingPending || loading} onClick={() => void retryPendingSaves()}>
              {savingPending ? tr(lang, "正在保存…", "Saving…") : tr(lang, "重试保存", "Retry saving")}
            </button>
          )}
          {!pendingCount && <button className="ml-3" onClick={() => { setStorageWarning(""); setCloudWarning(""); }} aria-label={tr(lang, "关闭提示", "Dismiss")}><X size={14} /></button>}
        </p>
      )}
      {showConvs && (
        <ConversationList
          convs={[...conversations, ...localChats]} currentId={currentConvId || localChatId}
          onSelect={openConv} onRemove={removeConv} records={validRecords}
          onVerdict={setVerdict} onDeleteRecord={deleteRecord} onOpenRecord={openRecord}
          onReviewDate={changeReviewDate} loggedIn={!!session} onSyncLocal={importLocalChat}
          syncNotice={syncNotice} syncing={syncing} initialTab={convsInitialTab}
          onClose={() => setShowConvs(false)} lang={lang}
        />
      )}
    </div>
  );
}
