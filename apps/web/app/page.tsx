"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentPropsWithoutRef } from "react";
import Link from "next/link";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  X,
  ChevronRight,
  ExternalLink,
  FileClock,
  History,
  LoaderCircle,
  Plus,
  Send,
  UserRound,
  ArrowUpRight,
  MessageSquare,
  SlidersHorizontal,
  Cpu,
  GraduationCap,
  TrendingUp,
  ShieldCheck,
  Copy,
  Check,
  ImageDown,
  CalendarPlus,
  AlertCircle,
  RotateCcw,
  CloudUpload,
} from "lucide-react";
import {
  PUBLIC_MODEL_OPTIONS,
  DEFAULT_MODEL_ID,
} from "@/lib/models-public";
import { PERSONAS, DEFAULT_PERSONA, getPersona } from "@/lib/personas";
import { UI, type Lang } from "@/lib/i18n";
import { supabase, supabaseEnabled } from "@/lib/supabase";
import {
  isUnsafeFollowup,
  questionKind as classifyQuestionKind,
  riskKinds,
  type QuestionKind,
  type RiskKind,
} from "@/lib/question";
import {
  analyticsSessionId,
  setAnalyticsUserId,
  trackProductEvent,
} from "@/lib/product-analytics";
import type { Session } from "@supabase/supabase-js";
import {
  listConversations,
  loadMessages,
  listRecords,
  saveRecord,
  updateRecordVerdict,
  updateReviewDate,
  syncLocalChat,
  deleteRecord as deleteCloudRecord,
  type ConvRow,
} from "@/lib/db";
import { normalizeResultHeader } from "@/lib/parse-answer";
import { dueReviewRecords, reconcileCloudRecords, sortRecordsForReview } from "@/lib/records";
import { hasAssistantFailure, isReviewablePrediction } from "@/lib/answer-status";
import { BrandMark } from "./components/brand-mark";
import { BRAND_IMAGE } from "@/lib/brand";
import { modelHistory, questionLengthError } from "@/lib/chat-history";
import { resolveQuestion } from "@/lib/conversation-context";
import { LOCAL_CHATS_KEY, readLocalChats, updateLocalChats, upsertLocalChat, type LocalChat } from "@/lib/local-chats";
import { dateInputValue, parseReviewDate, suggestedReviewAt } from "@/lib/review-date";
import { canonicalReportBody } from "@/lib/report-body";
import { groundReportAnswer } from "@/lib/report-answer";
import { groundReportSources, isGroundedSource } from "@/lib/report-sources";
import { answerIntent } from "@/lib/answer-intent";
import { deliverMessage, deleteConversationWithPending, pendingMessages, queueMessage, type PendingMessage } from "@/lib/message-outbox";

function MarkdownImage({
  node,
  className,
  alt,
  ...props
}: ComponentPropsWithoutRef<"img"> & { node?: unknown }) {
  void node;
  return (
    // Dynamic Hermes image URLs/data URLs are not known to Next's image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...props}
      alt={alt || "建联预测图谱"}
      loading="lazy"
      className={[
        "my-3 max-h-[520px] w-full rounded-2xl border border-zinc-200 object-contain shadow-sm dark:border-zinc-800",
        className || "",
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

const markdownComponents = {
  img: MarkdownImage,
};

type Msg = {
  id?: string;
  created_at?: string;
  role: "user" | "assistant";
  content: string;
  startedAt?: number;
  thinking?: string;
  searches?: string[];
  record?: MemRecord;
  error?: string;
  intent?: "normal" | "future";
};

type PathItem = { name: string; prob?: string; summary?: string };
type SourceItem = {
  title?: string;
  url?: string;
  published_at?: string;
  supports?: string;
};
type ResultHeader = {
  headline?: string;
  credibility?: string;
  credibility_reason?: string;
  horizon?: string;
  paths?: PathItem[];
  followups?: string[];
  sources?: SourceItem[];
  criteria?: string[];
  data_as_of?: string;
};

type Verdict = "pending" | "hit" | "partial" | "miss";
type MemRecord = {
  id: string;
  cloudState?: "pending" | "synced" | "local";
  question: string;
  model: string;
  headline: string;
  credibility?: string;
  horizon?: string;
  paths?: PathItem[];
  body?: string;
  credibilityReason?: string;
  sources?: SourceItem[];
  dataAsOf?: string;
  createdAt: number;
  reviewAt: number;
  verdict: Verdict;
};

const VERDICTS: { key: Verdict; zh: string; en: string }[] = [
  { key: "pending", zh: "待定", en: "Pending" },
  { key: "hit", zh: "命中", en: "Hit" },
  { key: "partial", zh: "部分", en: "Partial" },
  { key: "miss", zh: "落空", en: "Miss" },
];

function UserMenu({
  lang,
  email,
  dueCount,
  loggedIn,
  authEnabled,
  onDue,
  onRecords,
  onChats,
  onLogin,
  onSignOut,
}: {
  lang: Lang;
  email?: string;
  dueCount: number;
  loggedIn: boolean;
  authEnabled: boolean;
  onDue: () => void;
  onRecords: () => void;
  onChats: () => void;
  onLogin: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const initial = email?.trim()?.[0]?.toUpperCase() || (lang === "en" ? "Y" : "我");

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  const itemClass =
    "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-zinc-700 transition-colors hover:bg-brand-soft hover:text-brand dark:text-zinc-200";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={lang === "en" ? "Account and reviews" : "资料与复盘"}
        className="relative flex h-10 w-10 items-center justify-center rounded-full bg-brand text-sm font-medium text-white shadow-[0_6px_18px_-10px_rgba(27,107,93,0.7)] transition-transform hover:scale-[1.03]"
      >
        {loggedIn ? (
          <span>{initial}</span>
        ) : (
          <UserRound size={16} />
        )}
        {dueCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-partial px-1 text-[10px] font-semibold text-white">
            {dueCount}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+10px)] z-30 w-[16.5rem] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-[0_18px_50px_-24px_rgba(20,32,28,0.45)]"
        >
          <div className="border-b border-[var(--border)] px-3.5 py-3">
            <p className="text-sm text-zinc-900 dark:text-zinc-50">
              {loggedIn
                ? lang === "en"
                  ? "Your archive"
                  : "我的资料"
                : lang === "en"
                  ? "Local archive"
                  : "本机资料"}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-zinc-400">
              {loggedIn
                ? email
                : lang === "en"
                  ? "Predictions stay in this browser"
                  : "预测记录保存在当前浏览器"}
            </p>
          </div>
          <div className="p-1.5">
            <button type="button" role="menuitem" className={itemClass} onClick={() => run(onDue)}>
              <span className="inline-flex items-center gap-2">
                <FileClock size={15} />
                {lang === "en" ? "Due for review" : "待复盘"}
              </span>
              {dueCount > 0 ? (
                <span className="rounded-full bg-partial/15 px-1.5 text-[11px] font-medium text-partial">
                  {dueCount}
                </span>
              ) : (
                <span className="text-[11px] text-zinc-400">0</span>
              )}
            </button>
            <button type="button" role="menuitem" className={itemClass} onClick={() => run(onRecords)}>
              <span className="inline-flex items-center gap-2">
                <History size={15} />
                {lang === "en" ? "Predictions" : "预测记录"}
              </span>
            </button>
            <button type="button" role="menuitem" className={itemClass} onClick={() => run(onChats)}>
              <span className="inline-flex items-center gap-2">
                <UserRound size={15} />
                {lang === "en" ? "Chats" : "对话历史"}
              </span>
            </button>
          </div>
          {authEnabled ? (
            <div className="border-t border-[var(--border)] p-1.5">
              {loggedIn ? (
                <button type="button" role="menuitem" className={itemClass} onClick={() => run(onSignOut)}>
                  {lang === "en" ? "Sign out" : "退出登录"}
                </button>
              ) : (
                <button type="button" role="menuitem" className={itemClass} onClick={() => run(onLogin)}>
                  {lang === "en" ? "Sign in" : "登录"}
                </button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function fmtDate(ms: number, lang: Lang = "zh") {
  return new Date(ms).toLocaleDateString(lang === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function useDialogFocus(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => panelRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [open]);

  return panelRef;
}

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, intervalMs);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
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
        window.requestAnimationFrame(() => {
          el.scrollIntoView({ block: "nearest" });
        });
      }
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("orientationchange", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);

  return height;
}

// 从流式文本里解析结论块 ```future {...} ```
function parseAnswer(content: string): {
  header: ResultHeader | null;
  body: string;
  awaiting: boolean;
} {
  const parseHeader = (raw: string): ResultHeader | null => {
    try {
      return normalizeResultHeader(JSON.parse(raw.trim()));
    } catch {
      /* still streaming or malformed */
    }
    return null;
  };

  const splitJsonObjectAtStart = (text: string) => {
    if (!text.trimStart().startsWith("{")) return null;
    const leading = text.length - text.trimStart().length;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = leading; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === "\"") {
          inString = false;
        }
        continue;
      }
      if (ch === "\"") inString = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return {
            json: text.slice(leading, i + 1),
            body: text.slice(i + 1).trim(),
          };
        }
      }
    }
    return { json: text.slice(leading), body: "", incomplete: true };
  };

  const splitJsonObjectNearStart = (text: string) => {
    const firstBrace = text.indexOf("{");
    if (firstBrace < 0 || firstBrace > 1600) return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = firstBrace; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === "\"") {
          inString = false;
        }
        continue;
      }
      if (ch === "\"") inString = true;
      else if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return {
            json: text.slice(firstBrace, i + 1),
            body: text.slice(i + 1).replace(/^```/, "").trim(),
          };
        }
      }
    }
    return { json: text.slice(firstBrace), body: "", incomplete: true };
  };

  // 兼容:```future / ```json / 裸 ``` ——只要块内是含 headline 的合法 JSON 就当结论块
  // (Hermes 后端的模型偶尔会掉掉 future 标签)
  const fences = content.matchAll(/```\s*(?:future|json)?\s*([\s\S]*?)```/gi);
  for (const m of fences) {
    const raw = m[1].trim();
    if (!raw.startsWith("{")) continue;
    const header = parseHeader(raw);
    if (header) {
      const body = content.slice((m.index ?? 0) + m[0].length).trim();
      return { header, body, awaiting: false };
    }
    return { header: null, body: "", awaiting: true };
  }

  const ts = content.trimStart();
  const rawJson = splitJsonObjectAtStart(ts);
  if (rawJson) {
    if (!rawJson.incomplete) {
      const header = parseHeader(rawJson.json);
      if (header) return { header, body: rawJson.body, awaiting: false };
    }
    if (/^\{\s*"?(headline|credibility|horizon|paths|followups|sources)/i.test(ts)) {
      return { header: null, body: "", awaiting: true };
    }
  }

  const looseJson = splitJsonObjectNearStart(content);
  if (looseJson) {
    if (!looseJson.incomplete) {
      const header = parseHeader(looseJson.json);
      if (header) return { header, body: looseJson.body, awaiting: false };
    }
    if (/"?(headline|credibility|horizon|paths|followups|sources)"?\s*:/i.test(looseJson.json)) {
      return { header: null, body: "", awaiting: true };
    }
  }

  // 结论块还没闭合(正在流式生成):```future / ```json / ``` { 开头都算。
  if (/^```\s*(?:future|json)\b/i.test(ts) || /^```\s*\{/i.test(ts)) {
    return { header: null, body: "", awaiting: true };
  }
  return { header: null, body: content, awaiting: false };
}

function fallbackFutureAnswer(content: string): {
  header: ResultHeader;
  body: string;
} | null {
  const cleaned = content.trim();
  if (!cleaned || hasAssistantFailure(cleaned)) return null;
  const lines = cleaned
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const sectionTitle = /^(?:#{1,4}\s*)?(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:推演正文|完整推演|推演报告|正文|问题重述|边界|当前状态|状态锚点|关键驱动力|关键不确定性|历史类比|未来多路径|结构性迁移|可观察信号|失效条件|时间尺度)/;
  const cleanLine = (line: string) =>
    line
      .replace(/^#{1,4}\s*/, "")
      .replace(/^\*\*(.*?)\*\*$/, "$1")
      .replace(/^[-*>]\s*/, "")
      .trim();
  const explicit = lines.find((line) =>
    /^(?:#{1,4}\s*)?(?:\*\*)?(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]/.test(line),
  );
  const headlineLine =
    explicit ??
    lines.find((line) => /^#{1,4}\s+/.test(line) && !sectionTitle.test(line)) ??
    lines.find((line) => {
      const value = cleanLine(line);
      return (
        value.length >= 18 &&
        value.length <= 180 &&
        !sectionTitle.test(line) &&
        !/^(?:来源|数据源|指标|时间|路径[A-D一二三四])[：:]?/.test(value) &&
        !/^\|/.test(value)
      );
    });
  if (!headlineLine) return null;
  const headline = cleanLine(headlineLine)
    .replace(/^(?:一句话判断|核心判断|核心结论|核心教训|结论)[：:]\s*/, "")
    .slice(0, 120);
  if (!headline) return null;
  const paths: PathItem[] = [];
  for (let i = 0; i < lines.length && paths.length < 4; i += 1) {
    const match = cleanLine(lines[i]).match(
      /^(?:路径\s*)?[A-D一二三四][：:、.\s-]+(.+?)(?:[（(](?:概率|可能)[：:]?\s*([^)）]+)[)）])?$/,
    );
    if (!match) continue;
    const next = cleanLine(lines[i + 1] || "");
    paths.push({
      name: match[1].replace(/[（(](?:概率|可能)[^)）]*[)）]/, "").trim().slice(0, 60),
      prob: match[2]?.trim().slice(0, 30),
      summary:
        next && !/^路径\s*[A-D一二三四]/.test(next) && !sectionTitle.test(next)
          ? next.slice(0, 180)
          : undefined,
    });
  }
  const sources: SourceItem[] = [];
  const seen = new Set<string>();
  for (const match of cleaned.matchAll(/\[([^\]]{2,180})\]\((https?:\/\/[^)\s]+)\)/g)) {
    if (seen.has(match[2])) continue;
    seen.add(match[2]);
    sources.push({ title: match[1], url: match[2] });
    if (sources.length >= 6) break;
  }
  return {
    header: {
      headline,
      credibility: sources.length >= 2 ? "中等" : "较低",
      credibility_reason:
        sources.length >= 2
          ? `已提取 ${sources.length} 条可点击来源，关键数字仍应逐条核对。`
          : "未获得足够的可点击来源，结论仅作待核实的情景判断。",
      paths: paths.length ? paths : undefined,
      sources: sources.length ? sources : undefined,
    },
    body: cleaned,
  };
}

const PATH_STYLES = [
  {
    bar: "bg-emerald-500",
    chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  {
    bar: "bg-brand",
    chip: "bg-brand-soft text-brand",
  },
  {
    bar: "bg-rose-500",
    chip: "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
  },
  {
    bar: "bg-amber-500",
    chip: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  },
];

function CredibilityBadge({ level, lang }: { level?: string; lang: Lang }) {
  const label = typeof level === "string" ? level : "";
  if (!label) return null;
  const tone = label.includes("高")
    ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
    : label.includes("低")
      ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900"
      : "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tone}`}
    >
      {lang === "en" ? "Credibility" : "可信度"} {label}
    </span>
  );
}

function buildShareText(h: ResultHeader, lang: Lang): string {
  let t = h.headline ? h.headline + "\n" : "";
  const meta = [
    h.credibility
      ? `${lang === "en" ? "Credibility" : "可信度"}:${h.credibility}`
      : "",
    h.horizon ? `${lang === "en" ? "Horizon" : "时间尺度"}:${h.horizon}` : "",
  ].filter(Boolean);
  if (meta.length) t += meta.join(" | ") + "\n";
  (h.paths ?? []).forEach((p) => {
    t += `\n• [${lang === "en" ? "Prob." : "可能"}${p.prob ?? "-"}] ${p.name}:${p.summary ?? ""}`;
  });
  const sources = (h.sources ?? [])
    .filter((s) => s.title || s.url)
    .slice(0, 3)
    .map(
      (s, i) =>
        `${lang === "en" ? "Source" : "来源"}${i + 1}:${s.title || s.url}${s.url ? ` ${s.url}` : ""}`,
    );
  if (sources.length) t += "\n\n" + sources.join("\n");
  return (
    t.trim() +
    `\n\n${lang === "en" ? "Generated at" : "生成时间"}:${new Date().toLocaleString(lang === "en" ? "en-US" : "zh-CN")}` +
    (lang === "en"
      ? "\nAI projections are for reference only and are not financial, legal, medical, or decision advice.\n\n— Jianlian · Future Simulator"
      : "\nAI 推演仅供参考,不构成投资、法律、医疗或任何决策建议。\n\n— 建联 · 未来模拟器")
  );
}

// 流式阶段只过滤"已完整"的行:最后一个换行符之后的半截行原样保留。
// 否则半截行可能瞬时命中过滤词被永久误删(删到 future JSON 中间一行,结论块直接报废)。
function sanitizeStreamingText(raw: string) {
  const i = raw.lastIndexOf("\n");
  if (i < 0) return raw;
  return sanitizeAssistantText(raw.slice(0, i + 1)) + raw.slice(i + 1);
}

function sanitizeAssistantText(text: string) {
  return text
    .split("\n")
    .filter(
      (line) =>
        !/(A模式|B模式|C模式|A\s*[.、]\s*未来|B\s*[.、]\s*命盘|C\s*[.、]\s*普通|[ABC]\s*类|属于\s*[ABC]|未来推演类|个人运势类|普通问答类|推演模式|命盘模式|普通模式|内部分类|系统指令|system instruction|developer instruction|routing|router|future JSON|结论块|直接回答即可|蠢问题|傻问题|stupid question|user (asks|wants|is asking|question|input)|this is (a )?(simple|normal|future|fate)|belongs to|category [abc]|mode [abc]|这(是|属于).*类问题|这是未来推演问题|这是普通问答|这是命盘|不属于.*未来推演|按B模式|按 A|按 C)/i.test(
          line,
        ),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimStart();
}

function displayMarkdown(text: string) {
  return text
    .replace(
      /(?:^|\n)\s*MEDIA:\s*`?((?:https?:\/\/|data:image\/)[^\s`"')]+)`?\s*(?=\n|$)/gi,
      "\n\n![建联预测图谱]($1)\n\n",
    )
    .replace(
      /(?:^|\n)\s*MEDIA:\s*`?((?:\/|~\/|[A-Za-z]:[\\/])[^\s`"')]+\.(?:png|jpe?g|gif|webp))`?\s*(?=\n|$)/gi,
      () => "\n",
    )
    .replace(/```\s*(?:future|json)?\s*\n?\s*\{[\s\S]*?(?:"headline"|"credibility"|"paths"|"followups"|"candidates"|"stocks"|"ticker"|"code")[\s\S]*?\}\s*\n?```/gi, "")
    // 未闭合的 future/json 结论块(流中断或格式损坏):整段剪掉,别把原始 JSON 摆给用户
    .replace(/```\s*(?:future|json)\s*\n?\s*\{[\s\S]*$/i, "")
    .replace(/^\s*\{[\s\S]*?(?:"headline"|"credibility"|"paths"|"followups")[\s\S]*?\}\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitPredictionMap(markdown: string) {
  const images: string[] = [];
  const body = markdown
    .replace(
      /(?:^|\n)\s*MEDIA:\s*`?((?:https?:\/\/|data:image\/)[^\s`"')]+)`?\s*(?=\n|$)/gi,
      (_match, url: string) => {
        images.push(`![建联预测图谱](${url})`);
        return "\n";
      },
    )
    .replace(
      /!\[(?:建联预测图谱|建联漫画)\]\(([^)]+)\)/gi,
      (_match, url: string) => {
        images.push(`![建联预测图谱](${url})`);
        return "\n";
      },
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const seen = new Set<string>();
  const mapMarkdown = images
    .filter((img) => {
      if (seen.has(img)) return false;
      seen.add(img);
      return true;
    })
    .join("\n\n");

  return { body, mapMarkdown };
}

type ClientQuestionKind = QuestionKind;

function clientQuestionKind(text: string): ClientQuestionKind {
  return classifyQuestionKind(text);
}

function normalizeStatus(text: string, kind: ClientQuestionKind, lang: Lang) {
  const s = text.trim();
  const en = lang === "en";
  if (!s || /已连接|建联处理中/.test(s)) return "";
  // 旧图片服务已退役;状态文案只描述当前的结构整理,不承诺必然出图。
  if (/图谱|生成图|漫画|image/i.test(s))
    return en ? "🧩 Structuring the prediction…" : "🧩 正在整理预测结构…";
  if (/查现状/.test(s)) return en ? "Checking current facts…" : "正在查现状…";
  if (/查资料|搜索|search|读取|web/i.test(s))
    return en ? "Searching sources…" : "正在查资料…";
  if (/回答/.test(s)) return en ? "Answering…" : "正在回答…";
  if (kind === "future") return en ? "🧭 Identifying key variables…" : "🧭 正在识别关键变量…";
  return en ? "Answering…" : "正在回答…";
}

function publicErrorText(kind: ClientQuestionKind, lang: Lang) {
  if (kind === "future") {
    return lang === "en"
      ? "The simulator is busy right now. Please retry in a moment."
      : "推演引擎现在有点忙,请稍后重试。";
  }
  return lang === "en"
    ? "The service is busy right now. Please retry in a moment."
    : "服务现在有点忙,请稍后重试。";
}

function footerDisclaimer(kind: ClientQuestionKind, lang: Lang) {
  if (kind === "future") {
    return lang === "en"
      ? "AI projections are probabilistic and may be wrong. Not financial, legal, medical, or decision advice."
      : "AI 推演可能出错,仅供参考;不构成投资、法律、医疗或任何决策建议。";
  }
  return lang === "en"
    ? "AI can make mistakes. Verify important information."
    : "AI 可能出错,重要信息请自行核实。";
}

function riskNotice(risks: RiskKind[], lang: Lang) {
  if (!risks.length) return null;
  if (risks.includes("medical")) {
    return lang === "en"
      ? "Health answers are general information only. For urgent symptoms, contact local emergency care."
      : "健康相关内容只作一般信息。若有胸痛、呼吸困难、自伤风险等急症,请立即联系当地急救或医院。";
  }
  if (risks.includes("investment")) {
    return lang === "en"
      ? "This is not investment advice. No buy/sell, position sizing, or price-target guidance."
      : "这不是投资建议。不会给买卖指令、仓位或目标价,请自行核实并承担风险。";
  }
  if (risks.includes("legal")) {
    return lang === "en"
      ? "Legal answers are general information only. Local jurisdiction and evidence can change the outcome."
      : "法律相关内容只作一般信息。地区、证据和材料会改变判断,重要事项请咨询专业律师。";
  }
  if (risks.includes("education")) {
    return lang === "en"
      ? "Education policy depends on region, year, grade, and applicant category. Verify official local rules."
      : "教育政策取决于地区、年份、学段和适用对象。关键决策请核实当地官方口径。";
  }
  if (risks.includes("local") || risks.includes("news")) {
    return lang === "en"
      ? "This may depend on current local rules or latest events. Verify official or authoritative sources."
      : "这可能依赖本地规则或最新事件。请以官方或权威来源核实。";
  }
  if (risks.includes("minor") || risks.includes("sensitive")) {
    return lang === "en"
      ? "Avoid sharing unnecessary sensitive personal data."
      : "请避免填写不必要的敏感个人信息。";
  }
  return null;
}

function RiskNotice({ text }: { text: string }) {
  return (
    <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
      {text}
    </div>
  );
}

function PredictionCta({
  record,
  loggedIn,
  lang,
  onOpenRecords,
  onLogin,
  onReviewDate,
}: {
  record: MemRecord;
  loggedIn: boolean;
  lang: Lang;
  onOpenRecords: () => void;
  onLogin: () => void;
  onReviewDate: (id: string, value: string) => void;
}) {
  const reviewLabel = fmtDate(record.reviewAt, lang);
  const now = useNow();
  return (
    <div className="review-footer">
      <p className="flex items-center gap-2 font-medium"><Check size={14} className="shrink-0 text-brand" />
        {lang === "en"
          ? `${record.cloudState === "local" ? "Saved locally" : "Saved"} · Review on ${reviewLabel}`
          : `${record.cloudState === "local" ? "预测已保存在本机" : "预测已保存"} · ${reviewLabel} 复盘`}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <input type="date" aria-label={lang === "en" ? "Review date" : "复盘日期"}
          value={dateInputValue(record.reviewAt)} min={dateInputValue(now)}
          onChange={e => onReviewDate(record.id, e.target.value)}
          className="min-w-0 max-w-full rounded-md border border-[var(--border)] bg-transparent px-2 text-xs" />
        <button
          type="button"
          onClick={onOpenRecords}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-2.5 py-1.5 text-white transition-opacity hover:opacity-90"
        >
          <FileClock size={13} />
          {lang === "en" ? "Open records" : "打开复盘"}
        </button>
        <button
          type="button"
          onClick={() => downloadCalendarReminder(record, lang)}
          className="action-icon"
          title={lang === "en" ? "Add to calendar" : "加入日历"}
          aria-label={lang === "en" ? "Add to calendar" : "加入日历"}
        >
          <CalendarPlus size={16} />
        </button>
        {!loggedIn ? (
          <button
            type="button"
            onClick={onLogin}
            className="rounded-lg px-2.5 py-1.5 text-brand transition-colors hover:bg-brand-soft"
          >
            {lang === "en" ? "Sign in to sync" : "登录同步"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function icsText(value: string) {
  return value.replace(/[\\;,\n]/g, (match) => (match === "\n" ? "\\n" : `\\${match}`));
}

function downloadCalendarReminder(record: MemRecord, lang: Lang) {
  const start = new Date(record.reviewAt);
  const end = new Date(record.reviewAt + 30 * 60 * 1000);
  const stamp = (value: Date) => value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const title = lang === "en" ? "Review Jianlian prediction" : "复盘建联预测";
  const description = lang === "en"
    ? `Review: ${record.headline}`
    : `复盘问题：${record.question}\n结论：${record.headline}`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jianlian//Prediction Review//CN",
    "BEGIN:VEVENT",
    `UID:${record.id}@jianlian.site`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `jianlian-review-${record.reviewAt}.ics`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  trackProductEvent("calendar_reminder", { mode: "future" });
}

function AnswerFeedback({ lang, kind }: { lang: Lang; kind: QuestionKind }) {
  const [value, setValue] = useState<"helpful" | "needs_work" | null>(null);
  if (value) {
    return (
      <p className="mt-3 text-[11px] text-zinc-400">
        {lang === "en" ? "Thanks. This helps Jianlian improve." : "收到，这会帮助建联持续改进。"}
      </p>
    );
  }
  const choose = (next: "helpful" | "needs_work") => {
    setValue(next);
    trackProductEvent("answer_feedback", { value: next, kind });
  };
  return (
    <div className="mt-4 flex items-center gap-2 text-[11px] text-zinc-400">
      <span>{lang === "en" ? "Was this useful?" : "这次回答有帮助吗？"}</span>
      <button
        type="button"
        onClick={() => choose("helpful")}
        className="rounded-md border border-zinc-200 px-2 py-1 text-zinc-500 hover:border-emerald-300 hover:text-emerald-600 dark:border-zinc-700"
      >
        {lang === "en" ? "Helpful" : "有帮助"}
      </button>
      <button
        type="button"
        onClick={() => choose("needs_work")}
        className="rounded-md border border-zinc-200 px-2 py-1 text-zinc-500 hover:border-amber-300 hover:text-amber-600 dark:border-zinc-700"
      >
        {lang === "en" ? "Needs work" : "需改进"}
      </button>
    </div>
  );
}

const subscribeSpeechSupport = () => () => {};
const noSpeechSupport = () => false;
const getSpeechSupport = () => {
  if (typeof window === "undefined") return false;
  const w = window as typeof window & {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
};

function recordsStorageKey(userId: string | null | undefined) {
  return userId ? `fs_records_${userId}` : "fs_records_anon";
}

function loadStoredRecords(userId?: string | null): MemRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const key = recordsStorageKey(userId);
    const saved = localStorage.getItem(key);
    if (saved) {
      const records: MemRecord[] = JSON.parse(saved);
      // Old caches cannot distinguish a failed upload from a cloud deletion.
      // Retain a recovery copy before the first authoritative cloud refresh.
      if (userId && records.some(record => !record.cloudState) && !localStorage.getItem(`${key}_legacy_backup`)) {
        try { localStorage.setItem(`${key}_legacy_backup`, saved); }
        catch { return records.map(record => record.cloudState ? record : { ...record, cloudState: "local" }); }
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
  } catch {
    /* ignore */
  }
  return [];
}

function cloudToMem(r: Awaited<ReturnType<typeof listRecords>>[number]): MemRecord {
  return {
    id: r.id,
    question: r.question,
    model: r.model,
    headline: r.headline,
    credibility: r.credibility ?? undefined,
    horizon: r.horizon ?? undefined,
    paths: r.paths ?? undefined,
    body: r.body ?? undefined,
    credibilityReason: r.credibility_reason ?? undefined,
    sources: Array.isArray(r.sources) ? (r.sources as SourceItem[]) : undefined,
    dataAsOf: r.data_as_of ?? undefined,
    createdAt: new Date(r.created_at).getTime(),
    reviewAt: new Date(r.review_at).getTime(),
    verdict: r.verdict,
  };
}

const STREAM_FLUSH_MS = 50;

function clientMessageId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function CopyButton({ text, lang }: { text: string; lang: Lang }) {
  const [done, setDone] = useState(false);
  const label = done ? (lang === "en" ? "Copied" : "已复制") : (lang === "en" ? "Copy conclusion" : "复制结论");
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard 不可用时静默 */
        }
      }}
      className="action-icon"
      title={label}
      aria-label={label}
    >
      {done ? <Check size={16} /> : <Copy size={16} />}
    </button>
  );
}

function ShareCardButton({
  header,
  lang,
}: {
  header: ResultHeader;
  lang: Lang;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { downloadShareCard } = await import("@/lib/share-card");
          await downloadShareCard(header, lang);
        } finally {
          setBusy(false);
        }
      }}
      className="action-icon"
      title={lang === "en" ? "Download share image" : "下载分享图"}
      aria-label={busy ? (lang === "en" ? "Saving image" : "正在生成分享图") : (lang === "en" ? "Download share image" : "下载分享图")}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : <ImageDown size={16} />}
    </button>
  );
}

function sourceHost(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function ResultCard({
  header,
  lang,
  onPathAsk,
}: {
  header: ResultHeader;
  lang: Lang;
  onPathAsk?: (path: PathItem) => void;
}) {
  const sources = (header.sources ?? [])
    .filter((source) => source.title || source.url)
    .slice(0, 6);
  const linkedSourceCount = sources.filter((source) => /^https?:\/\//i.test(source.url || "")).length;
  const [credOpen, setCredOpen] = useState(false);
  return (
    <div className="mb-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        {header.headline ? (
          <h2 className="result-headline">
            {header.headline}
          </h2>
        ) : (
          <span />
        )}
        <div className="flex shrink-0 flex-wrap gap-1.5 sm:justify-end">
          <CopyButton text={buildShareText(header, lang)} lang={lang} />
          <ShareCardButton header={header} lang={lang} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand ring-1 ring-inset ring-brand/25">
          <FileClock size={13} />
          {lang === "en" ? "Jianlian report" : "建联报告"}
        </span>
        <button
          type="button"
          onClick={() => setCredOpen((o) => !o)}
          className="inline-flex"
        >
          <CredibilityBadge level={header.credibility} lang={lang} />
        </button>
        {header.horizon ? (
          <span className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
            {lang === "en" ? "Horizon" : "时间尺度"} · {header.horizon}
          </span>
        ) : null}
        <span className="inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
          {linkedSourceCount > 0
            ? lang === "en"
              ? `Evidence · ${linkedSourceCount} linked`
              : `证据 · ${linkedSourceCount} 条可核验`
            : lang === "en"
              ? "Freshness · needs verification"
              : "数据新鲜度 · 需核实"}
        </span>
      </div>
      {(credOpen || header.credibility_reason) && header.credibility_reason ? (
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">
          {header.credibility_reason}
        </p>
      ) : null}

      {sources.length > 0 ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-zinc-500">{lang === "en" ? `Sources (${sources.length})` : `查看来源 (${sources.length})`}</summary>
          <div className="mt-2 grid gap-2">
          {sources.map((source, i) => {
            const host = sourceHost(source.url);
            const title = source.title || host || `${lang === "en" ? "Source" : "来源"} ${i + 1}`;
            const className = "result-source";
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-zinc-700 dark:text-zinc-200">
                    {title}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
                    {[host, source.published_at].filter(Boolean).join(" · ") ||
                      (lang === "en" ? "Source details unavailable" : "来源信息待补全")}
                  </span>
                  {source.supports ? (
                    <span className="mt-1 block text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                      {lang === "en" ? "Supports: " : "支持判断："}{source.supports}
                    </span>
                  ) : null}
                </span>
                {source.url ? <ExternalLink size={14} className="mt-0.5 shrink-0 text-zinc-400" /> : null}
              </>
            );
            return source.url ? (
              <a
                key={`${source.url}-${i}`}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className={`${className} hover:border-brand hover:bg-brand-soft`}
              >
                {body}
              </a>
            ) : (
              <div key={`${source.title}-${i}`} className={className}>{body}</div>
            );
          })}
          </div>
        </details>
      ) : null}

      {header.paths && header.paths.length > 0 ? (
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {header.paths.map((p, i) => {
            const s = PATH_STYLES[i % PATH_STYLES.length];
            const clickable = Boolean(onPathAsk);
            const Tag = clickable ? "button" : "div";
            return (
              <Tag
                key={i}
                type={clickable ? "button" : undefined}
                onClick={
                  clickable
                    ? () => onPathAsk?.(p)
                    : undefined
                }
                className="result-path"
              >
                <div className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} />
                <div className="flex items-center justify-between gap-2 pl-1.5">
                  <span className="text-sm font-semibold">{p.name}</span>
                  {p.prob ? (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${s.chip}`}
                    >
                      {lang === "en" ? "Prob." : "可能"} {p.prob}
                    </span>
                  ) : null}
                </div>
                {p.summary ? (
                  <p className="mt-1.5 pl-1.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                    {p.summary}
                  </p>
                ) : null}
                {clickable ? (
                  <p className="mt-2 pl-1.5 text-[11px] font-medium text-brand">
                    {lang === "en" ? "Explore this path →" : "顺着这条路追问 →"}
                  </p>
                ) : null}
              </Tag>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function CollapsibleBody({ markdown, lang }: { markdown: string; lang: Lang }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
      <button
        onClick={() => setOpen((o) => !o)}
        className="mb-1 flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:hover:text-zinc-300"
      >
        <span className={`transition-transform ${open ? "rotate-90" : ""}`}>▸</span>
        {lang === "en"
          ? "Basis, signals, and invalidation"
          : "展开依据、信号和失效条件"}
      </button>
      {open ? (
        <div className="prose prose-zinc max-w-none break-words prose-sm dark:prose-invert prose-headings:font-semibold prose-h3:mb-2 prose-h3:mt-5 prose-h3:text-[15px] prose-p:my-2 prose-li:my-0.5 prose-pre:overflow-x-auto prose-table:block prose-table:overflow-x-auto prose-table:text-[13px] prose-th:bg-zinc-100 dark:prose-th:bg-zinc-800">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {displayMarkdown(markdown)}
          </ReactMarkdown>
        </div>
      ) : null}
    </div>
  );
}

function PredictionMapBlock({ markdown, lang }: { markdown: string; lang: Lang }) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const en = lang === "en";
  const match = markdown.match(/!\[[^\]]*\]\(([^)]+)\)/);
  const src = match?.[1] ?? "";

  useEffect(() => {
    if (!previewSrc) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewSrc(null);
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [previewSrc]);

  if (!markdown.trim()) return null;

  return (
    <div className="mt-4 border-t border-zinc-200/70 pt-4 dark:border-zinc-800">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-500 dark:text-zinc-400">
        <span>{en ? "Prediction map" : "预测图谱"}</span>
        {src ? <span className="text-zinc-400">{en ? "Click to zoom" : "点击放大"}</span> : null}
      </div>
      {src ? (
        <button
          type="button"
          onClick={() => {
            setPreviewSrc(src);
            trackProductEvent("map_zoom");
          }}
          className="block w-full cursor-zoom-in rounded-2xl text-left focus:outline-none focus:ring-2 focus:ring-brand/40"
          aria-label={en ? "Zoom prediction map" : "放大查看预测图谱"}
        >
          {/* Dynamic Hermes image URLs/data URLs are not known to Next's image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt="建联预测图谱"
            loading="lazy"
            className="my-0 max-h-[520px] w-full rounded-2xl border border-zinc-200 object-contain shadow-sm dark:border-zinc-800"
          />
        </button>
      ) : (
        <div className="prose prose-zinc max-w-none break-words prose-sm dark:prose-invert prose-img:my-0">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {markdown}
          </ReactMarkdown>
        </div>
      )}
      {previewSrc ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="预测图谱预览"
          onClick={() => setPreviewSrc(null)}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              setPreviewSrc(null);
            }}
            className="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-zinc-700 shadow-lg transition-colors hover:bg-white"
            aria-label="关闭预测图谱预览"
          >
            <X size={20} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewSrc}
            alt="建联预测图谱放大预览"
            className="max-h-[92vh] max-w-[96vw] rounded-xl object-contain shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  );
}

function ThinkingBlock({ active, lang }: { active: boolean; lang: Lang }) {
  const [open, setOpen] = useState(true);
  const en = lang === "en";

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-700 dark:hover:text-zinc-300"
      >
        {active ? (
          <span className="flex gap-1">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.3s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.15s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
          </span>
        ) : (
          <span>💭</span>
        )}
        <span>{active ? (en ? "Simulating…" : "正在推演…") : en ? "Thinking" : "思考过程"}</span>
        <span className="ml-auto text-[11px] text-zinc-400">
          {open ? (en ? "Collapse" : "收起") : en ? "Expand" : "展开"}
        </span>
      </button>
      {open && (
        <div className="border-t border-zinc-200/80 px-3.5 py-3 text-xs leading-relaxed text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          {active
            ? en
              ? "Organizing key variables, possible paths, and risk signals…"
              : "正在整理关键变量、可能路径和风险信号…"
            : en
              ? "Process details are hidden to avoid exposing internal reasoning or server scheduling."
              : "过程明细已隐藏,避免展示模型内部推理或服务端调度信息。"}
        </div>
      )}
    </div>
  );
}

const FUTURE_WAITING_CUES = [
  "正在识别关键变量…",
  "正在找历史参照类…",
  "正在核对现实锚点…",
  "正在拆可能路径…",
  "正在检查反证信号…",
];

const FUTURE_CONCLUSION_CUES = [
  "正在收束一句话判断…",
  "正在整理三条可能路径…",
  "正在标出关键不确定性…",
  "正在生成可复盘结论…",
];

const FUTURE_WAITING_CUES_EN = [
  "Identifying key variables…",
  "Finding historical reference classes…",
  "Anchoring to current facts…",
  "Mapping possible paths…",
  "Checking falsifying signals…",
];

const FUTURE_CONCLUSION_CUES_EN = [
  "Condensing the one-line judgment…",
  "Organizing possible paths…",
  "Marking key uncertainties…",
  "Finalizing a reviewable conclusion…",
];

function WaitingCue({
  kind,
  phase,
  lang,
}: {
  kind: ClientQuestionKind;
  phase: "start" | "conclusion";
  lang: Lang;
}) {
  const cues =
    kind === "future"
      ? phase === "conclusion"
        ? lang === "en"
          ? FUTURE_CONCLUSION_CUES_EN
          : FUTURE_CONCLUSION_CUES
        : lang === "en"
          ? FUTURE_WAITING_CUES_EN
          : FUTURE_WAITING_CUES
      : [
          lang === "en" ? "Jianlian is thinking…" : "建联正在思考…",
          lang === "en" ? "Organizing the answer…" : "正在组织答案…",
        ];
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setIndex((n) => (n + 1) % cues.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [cues.length, kind, phase]);

  return (
    <div className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
      <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
      {cues[index]}
    </div>
  );
}

function ThinkingElapsed({ startedAt, lang }: { startedAt?: number; lang: Lang }) {
  const [seconds, setSeconds] = useState(() =>
    startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0,
  );

  useEffect(() => {
    const update = () =>
      setSeconds(startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0);
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  return (
    <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
      <LoaderCircle size={14} className="animate-spin text-brand" />
      <span>{lang === "en" ? "Jianlian is working" : "建联推演中"}</span>
      <span className="ml-auto tabular-nums text-zinc-400" aria-label={`${seconds} seconds`}>
        {seconds} {lang === "en" ? "s" : "秒"}
      </span>
    </div>
  );
}

function PersonaDropdown({
  value,
  onChange,
  disabled,
  lang,
}: {
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
  lang: Lang;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cur = getPersona(value);
  const active = !!value;
  const listboxId = useId();
  const nameOf = (p: (typeof PERSONAS)[number]) =>
    lang === "en" ? p.en ?? p.label : p.label;
  const hintOf = (p: (typeof PERSONAS)[number]) => {
    if (lang === "zh") return p.hint;
    const hints: Record<string, string> = {
      "": "Neutral",
      musk: "Cost & physics",
      taleb: "Risk & fragility",
      munger: "Moats",
      ilya: "Scaling",
      zhangyiming: "Algorithms",
      naval: "Leverage",
      pg: "Startups",
      jobs: "Products",
      sunyuchen: "Narratives",
    };
    return hints[p.id];
  };

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        title={lang === "en" ? "Analyze through an expert's mind" : "用某位大咖的思维方式分析"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        className={`flex min-h-11 items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 sm:min-h-9 sm:px-2.5 ${
          active
            ? "bg-brand-soft text-brand hover:opacity-80"
            : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
        }`}
      >
        <span>🎭</span>
        <span className="max-w-[5rem] truncate">
          {active ? nameOf(cur) : lang === "en" ? "Experts" : "大咖视角"}
        </span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div
          id={listboxId}
          role="listbox"
          className="absolute bottom-full right-0 mb-2 max-h-[min(22rem,55vh)] w-[min(14rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        >
          {PERSONAS.map((p) => (
            <button
              key={p.id || "default"}
              type="button"
              role="option"
              aria-selected={p.id === value}
              onClick={() => {
                onChange(p.id);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                p.id === value ? "bg-brand-soft" : ""
              }`}
            >
              <span
                className={`text-[13px] font-medium ${
                  p.id === value
                    ? "text-brand"
                    : "text-zinc-700 dark:text-zinc-200"
                }`}
              >
                {nameOf(p)}
              </span>
              {hintOf(p) ? (
                <span className="shrink-0 text-[10px] text-zinc-400">{hintOf(p)}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function MicButton({
  disabled,
  lang,
  onText,
}: {
  disabled: boolean;
  lang: Lang;
  onText: (t: string) => void;
}) {
  const supported = useSyncExternalStore(
    subscribeSpeechSupport,
    getSpeechSupport,
    noSpeechSupport,
  );
  const [listening, setListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recRef = useRef<any>(null);

  if (!supported) return null;

  function toggle() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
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
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += t;
        else interim += t;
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
      type="button"
      onClick={toggle}
      disabled={disabled}
      aria-label={lang === "en" ? "Voice input" : "语音输入"}
      title={
        listening
          ? lang === "en"
            ? "Stop voice input"
            : "停止语音输入"
          : lang === "en"
            ? "Voice input"
            : "语音输入"
      }
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-40 sm:h-9 sm:w-9 ${
        listening
          ? "animate-pulse bg-rose-500 text-white"
          : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
      }`}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    </button>
  );
}

function AuthModal({
  open,
  onClose,
  lang,
}: {
  open: boolean;
  onClose: () => void;
  lang: Lang;
}) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const dialogRef = useDialogFocus(open, onClose);
  if (!open) return null;

  const closeReset = () => {
    setStep("email");
    setCode("");
    setErr("");
    onClose();
  };

  // 第一步:发验证码
  const sendCode = async () => {
    if (!email.includes("@")) {
      setErr(lang === "en" ? "Enter a valid email" : "请输入有效邮箱");
      return;
    }
    setLoading(true);
    setErr("");
    const { error } = await supabase.auth.signInWithOtp({ email });
    setLoading(false);
    if (error) {
      const msg = error.message || "";
      setErr(
        /rate limit|too many/i.test(msg)
          ? lang === "en"
            ? "Too many attempts. Please wait a minute and retry."
            : "发送太频繁,请一分钟后再试。"
          : /invalid/i.test(msg)
            ? lang === "en"
              ? "Invalid email address."
              : "邮箱格式无效,请检查后重试。"
            : lang === "en"
              ? "Failed to send the code. Please retry."
              : "验证码发送失败,请稍后重试。",
      );
    } else {
      setCode("");
      setStep("code");
    }
  };

  // 第二步:校验验证码登录
  const verify = async () => {
    const token = code.trim();
    if (token.length < 6) {
      setErr(lang === "en" ? "Enter the 6-digit code" : "请输入 6 位验证码");
      return;
    }
    setLoading(true);
    setErr("");
    const { error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });
    setLoading(false);
    if (error)
      setErr(
        lang === "en"
          ? "Invalid or expired code"
          : "验证码错误或已过期,请重试",
      );
    else closeReset(); // 登录态经 onAuthStateChange 自动设上
  };

  return (
    <div
      onClick={closeReset}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[color-mix(in_srgb,var(--foreground)_28%,transparent)] p-4 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[min(34rem,calc(100dvh-2rem))] w-full max-w-sm overflow-y-auto rounded-[1.6rem] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_24px_70px_-28px_rgba(20,32,28,0.5)]"
      >
        <h3 id="auth-title" className="text-lg font-semibold">
          {lang === "en" ? "Sign in" : "登录 / 注册"}
        </h3>
        <p className="mt-1 text-xs text-zinc-500">
          {step === "email"
            ? lang === "en"
              ? "Anonymous use is available. Sign in to sync conversations and prediction records."
              : "可以匿名使用。登录后会云端同步对话和预测复盘记录，便于跨设备继续。"
            : lang === "en"
              ? `Code sent to ${email}. Enter it to sign in.`
              : `验证码已发到 ${email},填进来即可登录。`}
        </p>

        {step === "email" ? (
          <>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendCode()}
              placeholder={lang === "en" ? "you@example.com" : "你的邮箱"}
              className="mt-4 w-full rounded-xl border border-black/[0.1] bg-transparent px-3 py-2.5 text-[15px] outline-none transition-colors focus:border-brand dark:border-white/15"
            />
            {err ? <p className="mt-2 text-xs text-rose-500">{err}</p> : null}
            <button
              onClick={sendCode}
              disabled={loading}
              className="mt-3 w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:bg-brand-hover disabled:opacity-50"
            >
              {loading
                ? lang === "en"
                  ? "Sending…"
                  : "发送中…"
                : lang === "en"
                  ? "Send code"
                  : "发送验证码"}
            </button>
          </>
        ) : (
          <>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              onKeyDown={(e) => e.key === "Enter" && verify()}
              placeholder={lang === "en" ? "6-digit code" : "6 位验证码"}
              autoFocus
              className="mt-4 w-full rounded-xl border border-black/[0.1] bg-transparent px-3 py-2.5 text-center text-lg tracking-[0.4em] outline-none transition-colors focus:border-brand dark:border-white/15"
            />
            {err ? <p className="mt-2 text-xs text-rose-500">{err}</p> : null}
            <button
              onClick={verify}
              disabled={loading}
              className="mt-3 w-full rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:bg-brand-hover disabled:opacity-50"
            >
              {loading
                ? lang === "en"
                  ? "Verifying…"
                  : "验证中…"
                : lang === "en"
                  ? "Verify & sign in"
                  : "验证并登录"}
            </button>
            <div className="mt-3 flex items-center justify-between text-xs text-zinc-400">
              <button
                onClick={() => {
                  setStep("email");
                  setErr("");
                }}
                className="transition-colors hover:text-zinc-600"
              >
                {lang === "en" ? "← Change email" : "← 换邮箱"}
              </button>
              <button
                onClick={sendCode}
                disabled={loading}
                className="transition-colors hover:text-zinc-600 disabled:opacity-50"
              >
                {lang === "en" ? "Resend code" : "重新发送"}
              </button>
            </div>
          </>
        )}

        <button
          onClick={closeReset}
          aria-label={lang === "en" ? "Cancel sign in" : "取消登录"}
          className="mt-3 w-full text-center text-xs text-zinc-400 transition-colors hover:text-zinc-600"
        >
          {lang === "en" ? "Cancel" : "取消"}
        </button>
      </div>
    </div>
  );
}

function ConversationList({
  convs,
  currentId,
  onSelect,
  onRemove,
  records,
  onVerdict,
  onDeleteRecord,
  onOpenRecord,
  onReviewDate,
  loggedIn,
  onSyncLocal,
  syncNotice,
  syncing,
  initialTab,
  onClose,
  lang,
}: {
  convs: ConvRow[];
  currentId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  records: MemRecord[];
  onVerdict: (id: string, v: Verdict) => void;
  onDeleteRecord: (id: string) => void;
  onOpenRecord: (record: MemRecord) => void;
  onReviewDate: (id: string, value: string) => void;
  loggedIn: boolean;
  onSyncLocal: (id: string) => void;
  syncNotice: string;
  syncing: boolean;
  initialTab: "chats" | "records";
  onClose: () => void;
  lang: Lang;
}) {
  const [tab, setTab] = useState<"chats" | "records">(initialTab);
  const dialogRef = useDialogFocus(true, onClose);
  const now = useNow();
  const due = dueReviewRecords(records, now);
  const sortedRecords = sortRecordsForReview(records, now);
  const resolved = records.filter((r) => r.verdict !== "pending");
  const score = resolved.reduce(
    (s, r) => s + (r.verdict === "hit" ? 1 : r.verdict === "partial" ? 0.5 : 0),
    0,
  );
  const rate = resolved.length
    ? Math.round((score / resolved.length) * 100)
    : null;
  const tabBtn = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
      active
        ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
        : "text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
    }`;
  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === "en" ? "History and predictions" : "历史和预测记录"}
      className="fixed inset-0 z-40 bg-[color-mix(in_srgb,var(--foreground)_28%,transparent)] backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="absolute left-0 top-0 flex h-full w-96 max-w-[88vw] flex-col border-r border-[var(--border)] bg-[var(--surface)] shadow-[0_24px_80px_-32px_rgba(20,32,28,0.55)]"
      >
        <div className="flex items-center justify-between border-b border-black/[0.06] px-3 py-2.5 dark:border-white/10">
          <div className="flex gap-1">
            <button onClick={() => setTab("chats")} className={tabBtn(tab === "chats")}>
              {lang === "en" ? "Chats" : "对话"}
            </button>
            <button onClick={() => setTab("records")} className={tabBtn(tab === "records")}>
              {lang === "en" ? "Predictions" : "预测记录"}
              {records.length ? ` ${records.length}` : ""}
            </button>
          </div>
          <button
            onClick={onClose}
            aria-label={lang === "en" ? "Close" : "关闭"}
            className="flex h-10 w-10 items-center justify-center text-zinc-400 transition-colors hover:text-zinc-600"
          >
            ✕
          </button>
        </div>

        {tab === "chats" ? (
          <div className="flex-1 overflow-y-auto p-2">
            {syncNotice ? <p role="status" className="px-3 py-2 text-xs text-zinc-500">{syncNotice}</p> : null}
            {!loggedIn && convs.length === 0 ? (
              <div className="px-3 py-8 text-center text-sm text-zinc-500">
                <p>
                  {lang === "en"
                    ? "No cloud history yet. Anonymous chats are not synced."
                    : "还没有本机对话。新对话会保存在当前浏览器。"}
                </p>
                <p className="mt-2 text-xs text-zinc-400">
                  {lang === "en"
                    ? "Sign in to sync conversations and prediction records across devices."
                    : "登录后可跨设备同步对话和预测复盘记录。"}
                </p>
              </div>
            ) : convs.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-zinc-400">
                {lang === "en" ? "No conversations yet" : "还没有历史会话"}
              </p>
            ) : (
              convs.map((c) => (
                <div
                  key={c.id}
                  className={`group flex items-center gap-1 rounded-lg px-2 ${
                    c.id === currentId
                      ? "bg-brand-soft"
                      : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  <button
                    onClick={() => onSelect(c.id)}
                    className="flex-1 truncate py-2 text-left text-sm text-zinc-700 dark:text-zinc-200"
                  >
                    {c.id.startsWith("local-") ? (lang === "en" ? "Local · " : "本机 · ") : ""}{c.title || (lang === "en" ? "Untitled" : "未命名")}
                  </button>
                  {loggedIn && c.id.startsWith("local-") ? <button type="button" onClick={() => onSyncLocal(c.id)} disabled={syncing}
                    title={lang === "en" ? "Sync this local chat" : "同步这段本机对话"} aria-label={lang === "en" ? "Sync this local chat" : "同步这段本机对话"}
                    className="flex h-10 w-10 shrink-0 items-center justify-center text-zinc-400 disabled:opacity-40"><CloudUpload size={16} /></button> : null}
                  <button
                    onClick={() => onRemove(c.id)}
                    aria-label={lang === "en" ? "Delete conversation" : "删除会话"}
                    className="flex h-10 w-10 shrink-0 items-center justify-center text-zinc-400 transition-colors hover:text-rose-500 sm:opacity-0 sm:group-hover:opacity-100"
                    title={lang === "en" ? "Delete" : "删除"}
                  >
                    🗑
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-3 py-3">
            <p className="px-1 pb-2 text-xs text-zinc-500">
              {lang === "en"
                ? `${records.length} predictions · ${resolved.length} reviewed`
                : `${records.length} 条推演 · 已结算 ${resolved.length} 条`}
              {rate !== null ? ` · ${lang === "en" ? "Hit rate" : "命中率"} ${rate}%` : ""}
              {due.length
                ? lang === "en"
                  ? ` · ${due.length} due`
                  : ` · ${due.length} 条待复盘`
                : ""}
            </p>
            {records.length === 0 ? (
              <p className="py-10 text-center text-sm text-zinc-500">
                {lang === "en"
                  ? "No prediction records yet. Future projections are saved in this browser so you can review them later."
                  : "还没有预测记录。每次推演会自动存档到当前浏览器,之后回来标命中/落空,就能积累一份可被现实检验的预测记录。"}
              </p>
            ) : (
              <div className="space-y-3">
                {sortedRecords.map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-xl border p-3 ${
                      r.verdict === "pending" && r.reviewAt <= now
                        ? "border-partial/40 bg-amber-50/70 dark:bg-amber-950/20"
                        : "border-zinc-200/80 dark:border-zinc-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs text-zinc-400">{r.question}</span>
                      <button
                        onClick={() => onDeleteRecord(r.id)}
                        aria-label={lang === "en" ? "Delete prediction" : "删除预测记录"}
                        className="shrink-0 text-xs text-zinc-400 hover:text-rose-500"
                      >
                        {lang === "en" ? "Delete" : "删除"}
                      </button>
                    </div>
                    <p className="mt-1 text-sm font-medium leading-snug">
                      {r.headline}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      {fmtDate(r.createdAt, lang)} {lang === "en" ? "projected" : "推演"} ·{" "}
                      {lang === "en" ? "review around" : "建议"} {fmtDate(r.reviewAt, lang)}
                      {lang === "en" ? "" : " 复查"}
                      {r.horizon ? ` · ${r.horizon}` : ""}
                      {r.verdict === "pending" && r.reviewAt <= now
                        ? lang === "en"
                          ? " · due now"
                          : " · 已到期"
                        : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <input type="date" aria-label={lang === "en" ? "Review date" : "复盘日期"}
                        value={dateInputValue(r.reviewAt)} min={dateInputValue(now)}
                        onChange={e => onReviewDate(r.id, e.target.value)}
                        className="max-w-full rounded-md border border-[var(--border)] bg-transparent px-1 text-xs" />
                      <button
                        type="button"
                        onClick={() => onOpenRecord(r)}
                        className="rounded-md bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand hover:opacity-80"
                      >
                        {lang === "en" ? "View answer" : "查看原文"}
                      </button>
                      {VERDICTS.map((v) => (
                        <button
                          key={v.key}
                          onClick={() => onVerdict(r.id, v.key)}
                          aria-pressed={r.verdict === v.key}
                          className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${
                            r.verdict === v.key
                              ? v.key === "hit"
                                ? "bg-hit text-white"
                                : v.key === "miss"
                                  ? "bg-miss text-white"
                                  : v.key === "partial"
                                    ? "bg-partial text-white"
                                    : "bg-zinc-600 text-white"
                              : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700"
                          }`}
                        >
                          {lang === "en" ? v.en : v.zh}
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

export default function Home() {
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
  const now = useNow();
  const viewportHeight = useVisualViewportHeight();
  const validRecords = records.filter(isReviewablePrediction);
  const dueRecords = dueReviewRecords(validRecords, now);

  // 登录状态:加载 + 订阅变化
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
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      applySession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // 登录后加载会话列表 + 云端复盘;登出则清空
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const refreshStartedAt = Date.now();
    listConversations().then(rows => { if (!cancelled) setConversations(rows); });
    listRecords().then((rows) => {
      if (cancelled) return;
      setRecords(current => reconcileCloudRecords(current, rows.map(cloudToMem), refreshStartedAt)
        .sort((a, b) => b.createdAt - a.createdAt));
    }).catch(() => {
      if (!cancelled) setStorageWarning(lang === "en" ? "Could not refresh cloud predictions. Your local copy is kept." : "云端预测记录刷新失败，本机副本已保留。");
    });
    return () => { cancelled = true; };
  }, [session, lang]);
  const t = UI[lang];
  const bottomRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const mobileTextareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestEpoch = useRef(0);
  const activeAssistant = useRef<string | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function persistLocal(update: (latest: LocalChat[]) => LocalChat[]) {
    try { setLocalChats(updateLocalChats(update)); setStorageWarning(""); }
    catch {
      setLocalChats(readLocalChats());
      setStorageWarning(lang === "en" ? "Local history could not be saved. Keep this page open; browser storage may be full." : "本机历史保存失败，请保留当前页面，浏览器存储可能已满。");
    }
  }

  async function persistCloud(entry: PendingMessage) {
    const durable = queueMessage(entry);
    const saved = await deliverMessage(entry);
    if (authOwner.current !== entry.owner) return;
    const remaining = pendingMessages(entry.owner).length;
    setPendingCount(remaining);
    if (!remaining) setCloudWarning("");
    if (!saved) setCloudWarning(durable
      ? (lang === "en" ? "Cloud save is incomplete. A local copy is kept; retry saving." : "云端保存尚未完成，已保留本机副本，请重试保存。")
      : (lang === "en" ? "Cloud and local saving failed. Keep this page open and retry saving." : "云端和本机保存均失败，请保留当前页面并重试保存。"));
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
    setCloudWarning(remaining
      ? (lang === "en" ? "Cloud save is still incomplete. Your copy is kept for retry." : "云端保存仍未完成，副本已保留，可再次重试。") : "");
    setSavingPending(false);
    void listConversations().then(rows => { if (authOwner.current === owner) setConversations(rows); });
  }

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === LOCAL_CHATS_KEY) setLocalChats(readLocalChats());
      const owner = authOwner.current;
      setPendingCount(owner ? pendingMessages(owner).length : 0);
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  useEffect(() => {
    if (!localChatId || !messages.length) return;
    const snapshot = messages.map(m => m.id === activeAssistant.current
      ? { ...m, error: lang === "en" ? "Answer was interrupted. Please retry." : "回答尚未完成，请重试。" } : m);
    const save = () => persistLocal(latest => upsertLocalChat(latest, localChatId, snapshot));
    const timer = setTimeout(save, loading ? 400 : 0);
    window.addEventListener("pagehide", save);
    return () => { clearTimeout(timer); window.removeEventListener("pagehide", save); };
    // Storage is an external snapshot; stream changes are intentionally debounced.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, localChatId, session, loading]);

  useEffect(() => {
    trackProductEvent("page_view", { initial_mode: "future" });
  }, []);

  useEffect(() => {
    if (!dueRecords.length) return;
    trackProductEvent("due_review_shown", { count: dueRecords.length });
  }, [dueRecords.length]);

  function stop() {
    requestEpoch.current += 1;
    clearTimeout(retryTimer.current);
    if (abortRef.current) {
      trackProductEvent("question_stop", { mode: "future", model });
    }
    abortRef.current?.abort();
    abortRef.current = null;
    const stopped = messages.map(m => m.id === activeAssistant.current
      ? { ...m, error: lang === "en" ? "Generation stopped before completion." : "已停止生成，回答尚未完成。" } : m);
    if (activeAssistant.current) setMessages(stopped);
    if (localChatId && stopped.length) persistLocal(latest => upsertLocalChat(latest, localChatId, stopped));
    activeAssistant.current = null;
    setLoading(false);
  }

  function newChat() {
    stop();
    setMessages([]);
    setCurrentConvId(null);
    setLocalChatId(null);
    try {
      localStorage.removeItem("fs_messages");
    } catch {
      /* ignore */
    }
  }

  // 打开一段云端历史会话
  async function openConv(id: string) {
    stop();
    const epoch = requestEpoch.current;
    if (id.startsWith("local-")) {
      const chat = readLocalChats().find(c => c.id === id);
      if (chat) {
        setMessages(chat.messages.map(m => ({ ...m, id: m.id || clientMessageId(), record: records.find(r => r.body === m.content) })));
        setLocalChatId(id);
        setCurrentConvId(null);
        setShowConvs(false);
      }
      return;
    }
    const owner = authOwner.current;
    const msgs = await loadMessages(id);
    if (epoch !== requestEpoch.current) return;
    const merged = new Map(msgs.map((m, i) => [m.id || `loaded-${i}`, m]));
    if (owner) for (const entry of pendingMessages(owner)) {
      if (entry.conversationId === id) merged.set(entry.message.id, entry.message);
    }
    const mapped = [...merged.values()].sort((a, b) => (a.created_at || "").localeCompare(b.created_at || "")).map((m) => ({
      id: m.id || clientMessageId(),
      role: m.role as Msg["role"],
      content: m.content,
      intent: m.intent,
    }));
    setMessages(mapped);
    setCurrentConvId(id);
    setLocalChatId(null);
    setShowConvs(false);
  }

  async function removeConv(id: string) {
    if (
      !window.confirm(
        lang === "en"
          ? "Delete this conversation? This cannot be undone."
          : "删除这段对话?删除后无法恢复。",
      )
    )
      return;
    if (id.startsWith("local-")) {
      if (localChatId === id) stop();
      persistLocal(latest => latest.filter(c => c.id !== id));
      if (localChatId === id) { setLocalChatId(null); setMessages([]); }
      return;
    }
    const owner = authOwner.current;
    if (!owner) return;
    const ok = await deleteConversationWithPending(owner, id);
    if (authOwner.current !== owner) return;
    if (!ok) { setCloudWarning(lang === "en" ? "Conversation deletion did not complete. Please retry." : "会话删除未完成，请重试。"); return; }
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
    if (
      !window.confirm(
        lang === "en"
          ? "Delete this prediction record?"
          : "删除这条预测记录?",
      )
    )
      return;
    setRecords((rs) => rs.filter((r) => r.id !== id));
    if (session) await deleteCloudRecord(id);
  }

  function openRecord(record: MemRecord) {
    stop();
    setCurrentConvId(null);
    setLocalChatId(null);
    const body = record.body || `结论：${record.headline}`;
    setMessages([
      { id: clientMessageId(), role: "user", content: record.question },
      { id: clientMessageId(), role: "assistant", content: body, record },
    ]);
    setShowConvs(false);
  }

  async function changeReviewDate(id: string, value: string) {
    const reviewAt = parseReviewDate(value);
    if (reviewAt === null) return;
    if (session && !(await updateReviewDate(id, reviewAt))) {
      setStorageWarning(lang === "en" ? "Review date could not be synced. Please retry." : "复盘日期同步失败，请重试。");
      return;
    }
    setRecords(rs => rs.map(r => r.id === id ? { ...r, reviewAt } : r));
    setMessages(ms => ms.map(m => m.record?.id === id ? { ...m, record: { ...m.record, reviewAt } } : m));
  }

  async function importLocalChat(id: string) {
    if (localChatId === id) stop();
    const chat = readLocalChats().find(c => c.id === id);
    if (!session || !chat || syncing) return;
    setSyncing(true);
    const owner = session.user.id;
    try {
      const ok = await syncLocalChat(owner, chat);
      if (authOwner.current !== owner) return;
      setSyncNotice(ok ? (lang === "en" ? "Synced. The local copy is kept." : "已同步，保留本机副本。")
        : (lang === "en" ? "Sync failed. Your local copy is safe; retry later." : "同步失败，本机副本仍在，请稍后重试。"));
      if (ok) {
        const rows = await listConversations();
        if (authOwner.current === owner) setConversations(rows);
      }
    } catch { setSyncNotice(lang === "en" ? "Sync failed. Retry later." : "同步失败，请稍后重试。"); }
    finally { setSyncing(false); }
  }

  function openRecords() {
    setConvsInitialTab("records");
    setShowConvs(true);
  }

  // 只在用户本来就贴近底部时自动跟随;正在回看上文时不打扰
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  useEffect(() => {
    const el = mobileTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  // 载入偏好。历史会话从「历史」打开;默认始终进入空白新对话。
  useEffect(() => {
    const loadPrefs = () => {
      try {
        const savedModel = localStorage.getItem("fs_model");
        if (savedModel && PUBLIC_MODEL_OPTIONS.some((m) => m.id === savedModel))
          setModel(savedModel);
        const savedLang = localStorage.getItem("fs_lang");
        const urlLang = new URLSearchParams(window.location.search).get("lang");
        if (urlLang === "en" || urlLang === "zh") setLang(urlLang);
        else if (savedLang === "en" || savedLang === "zh") setLang(savedLang);
        const savedPersona = localStorage.getItem("fs_persona");
        if (savedPersona !== null && PERSONAS.some((p) => p.id === savedPersona))
          setPersona(savedPersona);
        if (!authOwner.current) setRecords(loadStoredRecords(null));
        setLocalChats(readLocalChats());
      } catch {
        /* ignore */
      } finally {
        prefsLoadedRef.current = true;
      }
    };
    const id = window.setTimeout(loadPrefs, 0);
    return () => window.clearTimeout(id);
  }, []);

  // 记住语言选择
  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    if (!prefsLoadedRef.current) return;
    try {
      localStorage.setItem("fs_lang", lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  // 持久化战绩记录
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try {
      localStorage.setItem(
        recordsStorageKey(session?.user.id ?? null),
        JSON.stringify(records),
      );
    } catch {
      /* ignore */
    }
  }, [records, session?.user.id]);

  // 记住模型选择
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try {
      localStorage.setItem("fs_model", model);
    } catch {
      /* ignore */
    }
  }, [model]);

  // 记住大师视角选择
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try {
      localStorage.setItem("fs_persona", persona);
    } catch {
      /* ignore */
    }
  }, [persona]);

  // 出错后重试:去掉报错的那条回复 + 重发上一条提问(不重复气泡)
  function retry() {
    if (loading) return;
    let base = [...messages];
    if (base.length && base[base.length - 1].role === "assistant")
      base = base.slice(0, -1);
    if (!base.length || base[base.length - 1].role !== "user") return;
    const lastUserText = base[base.length - 1].content;
    base = base.slice(0, -1);
    send(lastUserText, base);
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
    const updateAssistant = (patch: Partial<Msg>) => {
      setMessages(ms => isCurrent() ? ms.map(m => m.id === assistantId ? { ...m, ...patch } : m) : ms);
    };
    let firstTextTracked = false;
    if (attempt === 0) {
      trackProductEvent("question_submit", {
        mode: "future",
        model,
        kind: questionKind,
      });
    }
    const history: Msg[] = [...base, { id: clientMessageId(), role: "user", content: q, created_at: new Date(questionStartedAt).toISOString() }];
    setMessages([
      ...history,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        startedAt: questionStartedAt,
        created_at: new Date(questionStartedAt + 1).toISOString(),
        thinking: "",
        intent: questionKind,
      },
    ]);
    setInput("");
    setLoading(true);
    // 主动发问必定回到底部(即使刚才在回看上文)
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ block: "end" }), 0);

    // 登录用户:确保会话存在,并存下这条提问
    // A local conversation stays local until the user explicitly imports it.
    const uid = localChatId ? undefined : session?.user.id;
    if (!uid && !localChatId) setLocalChatId(`local-${crypto.randomUUID()}`);
    const convId = currentConvId || (uid ? crypto.randomUUID() : null);
    const conversationTitle = currentConvId ? undefined : q;
    if (uid && convId) setCurrentConvId(convId);
    let didTimeout = false;
    let gotData = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    const defaultWatchdogMs = questionKind === "future" ? 180000 : 75000;
    const armWatchdog = (timeoutMs = defaultWatchdogMs) => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        didTimeout = true;
        ctrl.abort();
      }, timeoutMs); // 无任何数据 → 判为卡住,中止
    };
    armWatchdog();

    try {
      if (uid && convId) {
        await persistCloud({ owner: uid, conversationId: convId, title: conversationTitle,
          message: { id: history[history.length - 1].id!, role: "user", content: q,
            created_at: new Date(questionStartedAt).toISOString() } });
        void listConversations().then(rows => { if (isCurrent()) setConversations(rows); });
      }
      if (!isCurrent()) return;
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          persona,
          lang,
          sessionId: analyticsSessionId(),
          conversationId: convId,
          messages: modelHistory(history),
        }),
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        const validationText = res.status === 400 ? (await res.text()).slice(0, 180) : "";
        const errText = validationText || (
          res.status === 429
            ? lang === "en"
              ? "Too many requests. Please wait a few seconds and retry."
              : "请求太频繁了,休息几秒再试。"
            : publicErrorText(questionKind, lang));
        updateAssistant({ content: "", error: errText, searches: [] });
        trackProductEvent("question_error", {
          mode: "future",
          model,
          kind: questionKind,
          status: res.status,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accTextRaw = "";
      let accThinkingRaw = "";
      let accText = "";
      let accThinking = "";
      let accSearches: string[] = [];
      let completionMeta: Record<string, unknown> = {};
      let streamError: string | undefined;
      let completed = false;
      let validatedHeader: ResultHeader | null = null;
      let dirty = false;

      const flush = () => {
        dirty = false;
        const parsed = questionKind === "future" ? parseAnswer(accText) : null;
        // Autosaved drafts must not promote model-authored sources after a reload.
        const content = parsed?.header && !validatedHeader
          ? `\`\`\`future\n${JSON.stringify({ ...parsed.header, sources: [] }, null, 2)}\n\`\`\`\n\n${parsed.body}`
          : accText;
        updateAssistant({ content, thinking: accThinking, searches: accSearches, error: streamError, intent: questionKind });
      };

      const scheduleFlush = () => {
        dirty = true;
        if (flushTimer) return;
        flushTimer = setTimeout(() => {
          flushTimer = undefined;
          if (dirty) flush();
        }, STREAM_FLUSH_MS);
      };

      const apply = (line: string) => {
        if (!isCurrent()) return;
        const s = line.trim();
        if (!s) return;
        let evt: {
          type: string;
          text?: string;
          data?: ResultHeader;
          meta?: Record<string, unknown>;
        };
        try {
          evt = JSON.parse(s);
        } catch {
          return;
        }
        if (streamError) return;
        if (evt.type === "intent" && (evt.text === "normal" || evt.text === "future")) {
          questionKind = evt.text;
          updateAssistant({ intent: questionKind });
          armWatchdog(questionKind === "future" ? 180000 : 75000);
        } else if (evt.type === "thinking") {
          accThinkingRaw += evt.text || "";
          accThinking = sanitizeStreamingText(accThinkingRaw);
          gotData = true;
        } else if (evt.type === "text" || evt.type === "text_replace") {
          if (evt.type === "text_replace") {
            accTextRaw = evt.text || "";
            validatedHeader = null;
            completed = false;
          } else {
            accTextRaw += evt.text || "";
          }
          accText = sanitizeStreamingText(accTextRaw);
          gotData = true;
          if (!firstTextTracked && (evt.text || "").trim()) {
            firstTextTracked = true;
            trackProductEvent("question_first_text", {
              mode: "future",
              model,
              kind: questionKind,
              duration_ms: Date.now() - questionStartedAt,
              conversation_id: convId,
            });
          }
        } else if (evt.type === "result" && evt.data?.headline) {
          validatedHeader = normalizeResultHeader(evt.data);
          if (!parseAnswer(accTextRaw).header) {
            accTextRaw = `\`\`\`future\n${JSON.stringify(evt.data, null, 2)}\n\`\`\`\n\n${accTextRaw}`;
            accText = sanitizeStreamingText(accTextRaw);
          }
          gotData = true;
        } else if (evt.type === "done") {
          completed = true;
          completionMeta = evt.meta || {};
        } else if (evt.type === "status") {
          const status = normalizeStatus(evt.text || "", questionKind, lang);
          if (status && accSearches[accSearches.length - 1] !== status)
            accSearches = [...accSearches, status];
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
        let idx;
        while ((idx = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          apply(line);
        }
        if (streamError) { await reader.cancel(); break; }
      }
      if (buffer) apply(buffer);
      if (!isCurrent()) return;
      if (flushTimer) clearTimeout(flushTimer);

      // 流结束:此时所有行都完整了,做一次完整过滤
      accText = sanitizeAssistantText(accTextRaw);
      accThinking = sanitizeAssistantText(accThinkingRaw);
      if (streamError || hasAssistantFailure(accText) || !accText.trim() || !completed) {
        streamError ||= lang === "en"
          ? "No complete answer was received. Please try again."
          : "没有收到完整回答，请重新尝试。";
        flush();
        trackProductEvent("question_error", {
          mode: "future", model, kind: questionKind,
          reason: completed ? "engine" : "incomplete_stream",
          duration_ms: Date.now() - questionStartedAt,
        });
        return;
      }
      const finalHeader = validatedHeader as ResultHeader | null;
      if (questionKind === "future") accText = groundReportAnswer(accText, finalHeader, lang);
      flush();

      // 完成:若产出了结论卡,自动存入战绩(登录则上云)
      let { header: doneHeader } = parseAnswer(accText);
      if (!doneHeader && questionKind === "future") {
        const repaired = fallbackFutureAnswer(displayMarkdown(accText));
        if (repaired?.header.headline) {
          doneHeader = repaired.header;
          accText = `\`\`\`future\n${JSON.stringify(doneHeader, null, 2)}\n\`\`\`\n\n${accText}`;
          flush();
        }
      }
      // Save the completed answer independently of prediction-record metadata.
      if (uid && convId) {
        await persistCloud({ owner: uid, conversationId: convId, title: conversationTitle,
          message: { id: assistantId, role: "assistant", content: accText, model, persona,
            intent: questionKind, created_at: new Date().toISOString() } });
        void listConversations().then(rows => { if (isCurrent()) setConversations(rows); });
      }
      if (!isCurrent()) return;
      if (questionKind === "future" && doneHeader?.headline && isReviewablePrediction({ headline: doneHeader.headline, body: accText })) {
        const now = Date.now();
        const rec: MemRecord = {
          id:
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : String(now),
          question: q,
          model,
          cloudState: uid ? "pending" : "local",
          headline: doneHeader.headline,
          credibility: doneHeader.credibility,
          horizon: doneHeader.horizon,
          paths: doneHeader.paths,
          body: accText,
          credibilityReason: doneHeader.credibility_reason,
          sources: doneHeader.sources,
          dataAsOf: doneHeader.data_as_of,
          createdAt: now,
          reviewAt: suggestedReviewAt(q, doneHeader.horizon, now),
          verdict: "pending",
        };
        setRecords((rs) => [rec, ...rs]);
        if (uid) {
          let saved = false;
          try { saved = await saveRecord(uid, rec); } catch { /* Keep pending local record. */ }
          if (authOwner.current === uid) {
            if (saved) {
              rec.cloudState = "synced";
              setRecords(rs => rs.map(r => r.id === rec.id ? { ...r, cloudState: "synced" } : r));
            } else setStorageWarning(lang === "en" ? "Prediction saved locally; cloud sync did not complete." : "预测记录已保留在本机，云端同步未完成。");
          }
        }
        updateAssistant({ record: rec });

      }

      trackProductEvent("question_complete", {
        mode: "future",
        model,
        kind: questionKind,
        duration_ms: Date.now() - questionStartedAt,
        structured: Boolean(doneHeader?.headline),
        conversation_id: convId,
        request_id:
          typeof completionMeta.requestId === "string" ? completionMeta.requestId : null,
        tool_calls:
          typeof completionMeta.toolCalls === "number" ? completionMeta.toolCalls : null,
      });

    } catch (e) {
      if (requestEpoch.current !== epoch) return;
      if (e instanceof DOMException && e.name === "AbortError") {
        if (didTimeout) {
          setMessages(ms => requestEpoch.current === epoch ? ms.map(m => m.id === assistantId
            ? { ...m, error: lang === "en" ? "Response timed out. Please retry." : "响应超时，请重新尝试。", searches: [] } : m) : ms);
          trackProductEvent("question_error", {
            mode: "future",
            model,
            kind: questionKind,
            reason: "timeout",
            duration_ms: Date.now() - questionStartedAt,
          });
        }
        else {
          setMessages((messages) => messages.map((message) => message.id === assistantId
            ? { ...message, error: lang === "en" ? "Generation stopped before completion." : "已停止生成，回答尚未完成。" }
            : message));
        }
      } else {
        const msg = e instanceof Error ? e.message : String(e);
        const isNet =
          e instanceof TypeError ||
          /fetch|network|load failed|连接|网络|err_/i.test(msg);
        // 出字前的网络错误 → 静默自动重试一次(多为网络波动,首次冷启动易中)
        if (isNet && !gotData && attempt < 1) {
          updateAssistant({ content: lang === "en" ? "Reconnecting…" : "网络波动，正在自动重试…" });
          retryTimer.current = setTimeout(() => {
            if (requestEpoch.current === epoch) void send(q, base, attempt + 1);
          }, 1500);
          return;
        }
        const shown = isNet
          ? lang === "en"
            ? "Network connection failed. Please retry."
            : "网络没连上,点重试一般就好。"
          : publicErrorText(questionKind, lang);
        updateAssistant({ error: shown, searches: [] });
        trackProductEvent("question_error", {
          mode: "future",
          model,
          kind: questionKind,
          reason: isNet ? "network" : "engine",
          duration_ms: Date.now() - questionStartedAt,
        });
      }
    } finally {
      if (watchdog) clearTimeout(watchdog);
      if (flushTimer) clearTimeout(flushTimer);
      if (requestEpoch.current === epoch) {
        setMessages(ms => ms.map(m => m.id === assistantId ? { ...m, searches: [] } : m));
        setLoading(false);
        abortRef.current = null;
        activeAssistant.current = null;
      }
    }
  }

  const empty = messages.length === 0;
  const lastUserMessage =
    [...messages].reverse().find((m) => m.role === "user")?.content ?? input;
  const activeKind = clientQuestionKind(lastUserMessage);
  const defaultExamples = t.examples;

  const modePlaceholder = t.placeholder;

  return (
    <div
      className={`jianlian-shell theme-light h-dvh overflow-hidden bg-background text-foreground ${empty ? "is-welcome" : "has-conversation"}`}
      style={viewportHeight ? { height: viewportHeight } : undefined}
    >
      <aside className="workspace-sidebar" aria-label={lang === "en" ? "Workspace" : "工作台导航"}>
        <button className="sidebar-brand" onClick={newChat} title={t.backTitle}>
          <span className="brand-mark"><BrandMark size={42} /></span>
          <span className="font-display">{t.brand}<small>{lang === "en" ? "Future simulator" : "未来模拟器"}</small></span>
        </button>
        <button className="sidebar-new" onClick={newChat}><Plus size={17} />{lang === "en" ? "New conversation" : "新对话"}<ArrowUpRight size={14} /></button>
        <nav className="sidebar-nav">
          <button className="is-active" onClick={newChat} aria-current="page"><MessageSquare size={17} />{lang === "en" ? "Explore futures" : "未来推演"}</button>
          <button onClick={openRecords}><FileClock size={17} />{lang === "en" ? "Prediction journal" : "预测与复盘"}<span className="nav-count">{validRecords.length}</span></button>
          <button onClick={() => { setConvsInitialTab("chats"); setShowConvs(true); }}><History size={17} />{lang === "en" ? "Conversations" : "对话历史"}</button>
        </nav>
        <div className="sidebar-recent">
          <p className="sidebar-label">{lang === "en" ? "RECENT PREDICTIONS" : "最近的预测"}</p>
          {validRecords.length ? validRecords.slice(0, 5).map((record) => (
            <button key={record.id} onClick={() => openRecord(record)} title={record.question}><span />{record.question}</button>
          )) : <p className="sidebar-empty">{lang === "en" ? "Your next question starts here." : "下一个值得记录的判断，\n从你的问题开始。"}</p>}
        </div>
        {dueRecords.length > 0 ? <button className="sidebar-due" onClick={openRecords}><FileClock size={17} /><span>{lang === "en" ? `${dueRecords.length} ready to review` : `${dueRecords.length} 条预测待复盘`}</span><ArrowUpRight size={14} /></button> : null}
        <div className="sidebar-footer"><ShieldCheck size={15} /><span>{localChatId ? (lang === "en" ? "This conversation is saved locally" : "当前对话保存在本机") : session ? (lang === "en" ? "Signed in" : "已登录 · 云端同步") : (lang === "en" ? "Predictions saved locally" : "预测记录保存在本机")}</span><Link href="/privacy" title={lang === "en" ? "Privacy" : "隐私政策"}><ArrowUpRight size={14} /></Link></div>
      </aside>
      <header className="workspace-header">
        <div className="header-inner flex items-center gap-2">
          <button
            onClick={newChat}
            aria-label={lang === "en" ? "New chat" : "新对话"}
            title={lang === "en" ? "New chat" : "新对话"}
            className="mobile-new flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-brand-soft hover:text-brand"
          >
            {empty ? <Plus size={18} /> : <ChevronRight className="rotate-180" size={18} />}
          </button>
          <div className="header-context min-w-0 flex-1">
            <h1><span className="mobile-brand"><BrandMark size={24} />{t.brand}<span className="header-divider">/</span></span>{lang === "en" ? "Explore futures" : "未来推演"}</h1>
            <span className="header-caption">{lang === "en" ? "A question. More possibilities." : "保持好奇，不急于确定。"}</span>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button className="mobile-records action-icon" onClick={openRecords} title={lang === "en" ? "Prediction journal" : "预测与复盘"} aria-label={lang === "en" ? "Prediction journal" : "预测与复盘"}><FileClock size={18} /></button>
            <button
              onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
              aria-label={lang === "zh" ? "Switch to English" : "切换到中文"}
              title="中文 / English"
              className="hidden h-8 items-center rounded-full border border-[var(--border)] px-2.5 text-[11px] font-medium tracking-wide text-zinc-500 transition-colors hover:border-brand hover:text-brand sm:inline-flex"
            >
              {lang === "zh" ? "中 / EN" : "EN / 中"}
            </button>
            <UserMenu
              lang={lang}
              email={session?.user.email}
              dueCount={dueRecords.length}
              loggedIn={!!session}
              authEnabled={supabaseEnabled}
              onDue={() => {
                trackProductEvent("home_entry", { entry: "reviews" });
                openRecords();
              }}
              onRecords={openRecords}
              onChats={() => {
                setConvsInitialTab("chats");
                setShowConvs(true);
              }}
              onLogin={() => {
                setShowLogin(true);
                trackProductEvent("login_open", { source: "header" });
              }}
              onSignOut={() => supabase.auth.signOut()}
            />
          </div>
        </div>
      </header>

      <div className="workspace-stage flex min-h-0 flex-col">
        <main
          ref={mainRef}
          className="conversation-scroll min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
        <div className="conversation-content mx-auto flex min-h-full flex-col px-4 py-4 sm:px-6 sm:py-6">
          {empty ? (
            <div className="welcome-intro text-center">
              <Image className="welcome-emblem" src={BRAND_IMAGE} width={112} height={112} sizes="(max-width: 767px) 88px, 112px" alt="建联几何折面标志" priority />
              <p className="welcome-eyebrow"><span />{lang === "en" ? "JIANLIAN / FUTURE SIMULATOR" : "建联 · 未来模拟器"}</p>
              <h2 className="font-display">{lang === "en" ? "What could tomorrow hold?" : "与未来，建一场对话。"}</h2>
              <p className="welcome-subtitle">{lang === "en" ? "Follow today's signals. Explore tomorrow's possibilities." : "从当下的线索，看见未来的可能。"}</p>
            </div>
          ) : (
            <div
              className="space-y-5 pb-4"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-busy={loading}
            >
              {messages.map((m, i) => {
                const isLast = i === messages.length - 1;
                const isStreaming = loading && isLast;
                if (m.role === "user") {
                  return (
                    <div key={m.id ?? i} className="flex justify-end">
                      <div className="max-w-[80%] break-words whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[15px] text-white shadow-[0_8px_22px_-10px_rgba(27,107,93,0.55)]">
                        {m.content}
                      </div>
                    </div>
                  );
                }
                const thinkingActive = isStreaming && !m.content;
                const latestStatus =
                  isStreaming && m.searches?.length
                    ? m.searches[m.searches.length - 1]
                    : "";
                const nothingYet =
                  isStreaming && !m.content && !m.thinking && !latestStatus;
                const previousUser = messages[i - 1]?.role === "user" ? messages[i - 1].content : "";
                const previousKind = answerIntent(m.content, previousUser, m.intent);
                const failure = m.error || (hasAssistantFailure(m.content) ? publicErrorText(previousKind, lang) : "");
                if (failure) return (
                  <div key={m.id ?? i} className="assistant-answer">
                    <div className="answer-byline"><BrandMark size={18} /><span>{t.brand}</span><span className="answer-byline-rule" /></div>
                    <div role="alert" className="border-l-2 border-amber-500/60 py-1 pl-4">
                      <h3 className="flex items-center gap-2 text-base font-medium"><AlertCircle size={18} className="text-amber-400" />{lang === "en" ? "Answer not completed" : "本次回答未完成"}</h3>
                      <p className="mt-2 text-sm text-zinc-400">{failure}</p>
                      {previousKind === "future" ? <p className="mt-1 text-xs text-zinc-500">{lang === "en" ? "Not saved as a prediction." : "未保存为预测记录。"}</p> : null}
                      {isLast && !loading ? <button onClick={retry} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:border-brand hover:text-brand"><RotateCcw size={15} />{lang === "en" ? "Try again" : "重新尝试"}</button> : null}
                    </div>
                  </div>
                );
                const warning = riskNotice(riskKinds(previousUser), lang);
                const parsed =
                  previousKind === "future"
                    ? parseAnswer(m.content)
                    : { header: null, body: m.content, awaiting: false };
                const { header, body } = parsed;
                // awaiting 只在流式中有效;流结束后解析不出结论块就走降级渲染,绝不留空白
                const awaiting = parsed.awaiting && isStreaming;
                const fallback =
                  !header &&
                  !awaiting &&
                  !isStreaming &&
                  previousUser &&
                  previousKind === "future"
                    ? fallbackFutureAnswer(
                        displayMarkdown(m.content) || m.content.replace(/```/g, ""),
                      )
                    : null;
                const sourceHeader = header ?? fallback?.header ?? null;
                const sources = isStreaming ? [] : (header?.sources ?? []).filter(source =>
                  source.url && isGroundedSource(source.url, header?.sources));
                const displayHeader = sourceHeader ? { ...sourceHeader, sources } : null;
                const displayBody = header ? body : fallback?.body;
                const renderContent = displayHeader ? displayBody ?? "" : m.content;
                const reportBody = displayHeader ? canonicalReportBody(renderContent, displayHeader.paths, lang) : renderContent;
                const splitBody = splitPredictionMap(previousKind === "future"
                  ? groundReportSources(reportBody, sources, lang) : reportBody);
                const safeFollowups = (displayHeader?.followups ?? []).filter(
                  (f) => !isUnsafeFollowup(f),
                );
                const askPath = (path: PathItem) => {
                  trackProductEvent("followup_click", {
                    mode: "future",
                    model,
                    source: "path",
                  });
                  const q =
                    lang === "en"
                      ? `If the path "${path.name}" plays out${path.summary ? ` (${path.summary})` : ""}, what should I watch in the next 12 months, and what would falsify it?`
                      : `如果走「${path.name}」这条路径${path.summary ? `（${path.summary}）` : ""}，未来 12 个月该盯哪些信号？什么情况会证伪？`;
                  send(q);
                };
                return (
                  <div
                    key={m.id ?? i}
                    className="assistant-answer"
                  >
                    <div className="answer-byline"><BrandMark size={18} /><span>{t.brand}</span><span className="answer-byline-rule" /></div>
                    {isStreaming ? (
                      <ThinkingElapsed startedAt={m.startedAt} lang={lang} />
                    ) : null}
                    {isStreaming && m.thinking && !displayHeader ? (
                      <ThinkingBlock active={thinkingActive} lang={lang} />
                    ) : null}
                    {nothingYet ? (
                      <WaitingCue kind={previousKind} phase="start" lang={lang} />
                    ) : null}
                    {latestStatus && !displayHeader ? (
                      <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />
                        {latestStatus}
                      </div>
                    ) : null}
                    {awaiting && !header && isStreaming ? (
                      <WaitingCue kind={previousKind} phase="conclusion" lang={lang} />
                    ) : null}
                    {warning ? <RiskNotice text={warning} /> : null}
                    {displayHeader ? (
                      <ResultCard
                        header={displayHeader}
                        lang={lang}
                        onPathAsk={!loading && isLast ? askPath : undefined}
                      />
                    ) : null}
                    {splitBody.mapMarkdown ? (
                      <PredictionMapBlock markdown={splitBody.mapMarkdown} lang={lang} />
                    ) : null}
                    {displayHeader && splitBody.body ? (
                      <CollapsibleBody markdown={splitBody.body} lang={lang} />
                    ) : null}
                    {displayHeader && m.record && !loading ? (
                      <PredictionCta
                        record={m.record}
                        loggedIn={!!session}
                        lang={lang}
                        onOpenRecords={openRecords}
                        onLogin={() => setShowLogin(true)}
                        onReviewDate={changeReviewDate}
                      />
                    ) : null}
                    {!displayHeader && !awaiting && m.content ? (
                      <div className="prose prose-zinc max-w-none break-words prose-sm dark:prose-invert prose-headings:font-semibold prose-h3:mb-2 prose-h3:mt-5 prose-h3:text-[15px] prose-p:my-2 prose-li:my-0.5 prose-pre:overflow-x-auto prose-table:block prose-table:overflow-x-auto prose-table:text-[13px] prose-th:bg-zinc-100 dark:prose-th:bg-zinc-800">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                          {displayMarkdown(splitBody.body)}
                        </ReactMarkdown>
                      </div>
                    ) : null}
                    {!isStreaming && m.content && previousUser ? (
                      <AnswerFeedback lang={lang} kind={previousKind} />
                    ) : null}
                    {safeFollowups.length > 0 &&
                    isLast &&
                    !loading ? (
                      <div className="mt-5 space-y-2 border-t border-zinc-200/70 pt-4 dark:border-zinc-800">
                        <p className="text-xs font-medium text-zinc-500">
                          {lang === "en" ? "Continue from this judgment" : "顺着这次判断继续"}
                        </p>
                        <div className="grid gap-2 sm:grid-cols-1">
                          {safeFollowups.map((f, j) => (
                            <button
                              key={j}
                              onClick={() => {
                                trackProductEvent("followup_click", {
                                  mode: "future",
                                  model,
                                  source: "suggestion",
                                });
                                send(f);
                              }}
                              className="rounded-xl border border-brand/20 bg-brand-soft px-4 py-3 text-left text-sm font-medium text-brand transition-all hover:border-brand"
                            >
                              {f}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {isLast &&
                    !loading &&
                    (m.content.includes("[错误]") ||
                      m.content.includes("[推演出错]")) ? (
                      <button
                        onClick={retry}
                        className="mt-3 inline-flex items-center gap-1 rounded-full border border-black/[0.08] bg-white/60 px-3 py-1.5 text-xs text-zinc-600 transition-colors hover:border-brand hover:text-brand dark:border-white/10 dark:bg-zinc-900/50 dark:text-zinc-300"
                      >
                        ↻ {lang === "en" ? "Retry" : "重试"}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
        </main>

      {/* One composer moves into the welcome layout and stays anchored during chat. */}
      <div
        className="composer-dock shrink-0"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="composer-form mx-auto px-3 py-2 sm:px-6 sm:py-3"
        >
          <div className="question-composer p-1.5 sm:p-2">
            <div className="flex min-w-0 items-end gap-1.5">
              <textarea
                ref={mobileTextareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onInput={(e) => {
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 140)}px`;
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                placeholder={modePlaceholder}
                aria-label={lang === "en" ? "Your question" : "你的问题"}
                rows={1}
                enterKeyHint="send"
                autoComplete="off"
                onFocus={() => {
                  window.setTimeout(() => {
                    mobileTextareaRef.current?.scrollIntoView({ block: "nearest" });
                  }, 80);
                }}
                className="max-h-36 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-[16px] leading-relaxed outline-none placeholder:text-zinc-400 sm:text-[15px]"
              />
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                aria-expanded={showAdvanced}
                aria-label={lang === "en" ? "Options" : "选项"}
                  className={`mb-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 lg:hidden ${
                  showAdvanced ? "bg-zinc-100 text-brand dark:bg-zinc-800" : ""
                }`}
              >
                <SlidersHorizontal
                  size={18}
                  className={`transition-transform ${showAdvanced ? "rotate-180" : ""}`}
                />
              </button>
              {loading ? (
                <button
                  type="button"
                  onClick={stop}
                  aria-label={lang === "en" ? "Stop generating" : "停止生成"}
                  className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 text-zinc-600 transition-colors hover:bg-zinc-300 dark:bg-zinc-700 dark:text-zinc-100"
                >
                  <span className="h-3 w-3 rounded-[3px] bg-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label={lang === "en" ? "Send" : "发送"}
                  className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-white transition-opacity hover:bg-brand-hover disabled:opacity-30"
                >
                  <Send size={16} />
                </button>
              )}
            </div>
            <div
              className={`min-w-0 flex-wrap items-center gap-1.5 border-t border-zinc-100 px-1 pt-2 dark:border-zinc-800 ${
                showAdvanced ? "flex" : "hidden lg:flex"
              }`}
            >
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="hidden min-h-8 rounded-lg px-2.5 text-xs text-zinc-500 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:inline-flex lg:items-center"
              >
                <SlidersHorizontal size={14} className="mr-1.5" />{showAdvanced
                  ? lang === "en"
                    ? "Hide"
                    : "收起"
                  : lang === "en"
                    ? "Options"
                    : "选项"}
              </button>
              {showAdvanced ? (
                <>
                  <PersonaDropdown
                    value={persona}
                    onChange={setPersona}
                    disabled={loading}
                    lang={lang}
                  />
                  <button
                    type="button"
                    onClick={() => setLang((l) => (l === "zh" ? "en" : "zh"))}
                    className="min-h-8 rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-500 lg:hidden dark:border-zinc-700"
                  >
                    {lang === "zh" ? "EN" : "中"}
                  </button>
                </>
              ) : null}
              <div className="ml-auto flex items-center gap-1">
                <MicButton disabled={loading} lang={lang} onText={setInput} />
              </div>
            </div>
          </div>
          <p className="mt-1.5 hidden text-center text-[11px] leading-relaxed text-zinc-400 sm:block">
            {footerDisclaimer(activeKind, lang)}
            <span className="mx-1">·</span>
            <Link
              href="/privacy"
              className="underline underline-offset-2 transition-colors hover:text-brand"
            >
              {lang === "en" ? "Privacy" : "隐私政策"}
            </Link>
          </p>
        </form>
        {empty ? <div className="question-examples">
          <p>{lang === "en" ? "A PLACE TO BEGIN" : "从一个好问题开始"}<span /></p>
          <div className="example-grid">{defaultExamples.map((example, index) => {
            const Icon = [Cpu, GraduationCap, TrendingUp][index % 3];
            const labels = lang === "en" ? ["Technology", "Society", "Business"] : ["科技与职业", "教育与社会", "产业与商业"];
            return <button key={example} onClick={() => send(example)}><span className={`example-category category-${index}`}><Icon size={16} />{labels[index % 3]}</span><span className="example-question">{example}<ArrowUpRight size={15} /></span></button>;
          })}</div>
        </div> : null}
      </div>
      </div>

      <AuthModal
        open={showLogin}
        onClose={() => setShowLogin(false)}
        lang={lang}
      />
      {storageWarning || cloudWarning || pendingCount ? <p role="alert" className="fixed bottom-2 left-4 right-4 z-50 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        {storageWarning || cloudWarning || (lang === "en" ? "Some cloud messages still need saving. Your local copy is kept." : "有对话尚未完成云端保存，本机副本已保留。")}
        {session && pendingCount > 0 ? <button className="ml-3 underline disabled:opacity-50" disabled={savingPending || loading} onClick={() => void retryPendingSaves()}>{savingPending ? (lang === "en" ? "Saving…" : "正在保存…") : (lang === "en" ? "Retry saving" : "重试保存")}</button> : null}
        {!pendingCount ? <button className="ml-3" onClick={() => { setStorageWarning(""); setCloudWarning(""); }} aria-label={lang === "en" ? "Dismiss" : "关闭提示"}><X size={14} /></button> : null}
      </p> : null}
      {showConvs ? (
        <ConversationList
          convs={[...conversations, ...localChats]}
          currentId={currentConvId || localChatId}
          onSelect={openConv}
          onRemove={removeConv}
          records={validRecords}
          onVerdict={setVerdict}
          onDeleteRecord={deleteRecord}
          onOpenRecord={openRecord}
          onReviewDate={changeReviewDate}
          loggedIn={!!session}
          onSyncLocal={importLocalChat}
          syncNotice={syncNotice}
          syncing={syncing}
          initialTab={convsInitialTab}
          onClose={() => setShowConvs(false)}
          lang={lang}
        />
      ) : null}
    </div>
  );
}
