"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  LayoutGrid,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Square,
  SquareMenu,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_SCHOOL_CONFIG,
  birthHintToInput,
  buildMasterSystemContext,
  buildSynastryAiPrompt,
  computeFullHoroscope,
  computeFullZiwei,
  computeSynastry,
  detectClassicPatterns,
  extractBirthFromConversation,
  getYearGanzhiLabel,
  loadAstrolabeTheme,
  renderAstrolabePng,
  renderVerdictCardPng,
  saveAstrolabeTheme,
  type AstrolabeTheme,
  type HoroscopeLayer,
  type ParsedBirthHint,
  type PartialBirthState,
} from "@/lib/ziwei";
import { AstrolabeGrid } from "./AstrolabeGrid";
import { HoroscopeBar } from "./HoroscopeBar";
import { MasterMarkdown } from "./MasterMarkdown";
import { MobilePalaceReader } from "./MobilePalaceReader";
import { QuickBirthSheet } from "./QuickBirthSheet";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  castSummary?: string;
  synastryNote?: string;
  statusText?: string;
  error?: string;
};

type SavedChat = {
  id: string;
  title: string;
  updatedAt: string;
  birthHint?: ParsedBirthHint | null;
  partnerHint?: ParsedBirthHint | null;
  messages: ChatTurn[];
};

const CHATS_STORAGE_KEY = "jl_ziwei_master_chats_v2";
const SELF_BIRTH_KEY = "jl_ziwei_self_birth_v1";

function loadSavedChats(): SavedChat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CHATS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedChats(chats: SavedChat[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(chats.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

function loadRememberedBirth(): ParsedBirthHint | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SELF_BIRTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParsedBirthHint;
    return parsed && typeof parsed.date === "string" && parsed.gender ? parsed : null;
  } catch {
    return null;
  }
}

function saveRememberedBirth(hint: ParsedBirthHint | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!hint) window.localStorage.removeItem(SELF_BIRTH_KEY);
    else window.localStorage.setItem(SELF_BIRTH_KEY, JSON.stringify(hint));
  } catch {
    // ignore quota errors
  }
}

function currentIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return "今天";
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return "昨天";
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function describePartialBirth(partial: PartialBirthState): string {
  const got: string[] = [];
  const missing: string[] = [];
  if (partial.date) got.push(`${partial.calendar === "lunar" ? "农历" : "公历"} ${partial.date}`);
  else missing.push("出生年月日");
  if (typeof partial.hour === "number") {
    got.push(`${String(partial.hour).padStart(2, "0")}:${String(partial.minute ?? 0).padStart(2, "0")}`);
  } else {
    missing.push("出生时辰或大概几点");
  }
  if (partial.gender) got.push(`${partial.gender}命`);
  else missing.push("性别");
  if (partial.cityName) got.push(`出生地 ${partial.cityName}`);

  if (got.length === 0) return "";
  return `已告知：${got.join("、")}；还缺：${missing.join("、")}`;
}

function buildFollowUps(lastQuestion: string, hasChart: boolean): string[] {
  if (!hasChart) {
    return ["我不太记得出生时辰，能帮我推吗？"];
  }
  if (/工作|事业|跳槽|创业|职场|打工|升职/.test(lastQuestion)) {
    return ["今年具体哪几个月最关键？", "顺便看看我今年的财运", "那感情方面怎么走？"];
  }
  if (/感情|对象|伴侣|婚姻|分手|复合|桃花|合盘/.test(lastQuestion)) {
    return ["今年感情的关键月份在哪？", "我适合什么性格的另一半？", "顺便看看今年事业和财运"];
  }
  if (/财|钱|投资|赚钱|副业/.test(lastQuestion)) {
    return ["今年哪几个月进财最稳？", "我最容易在什么地方破财？", "事业上该怎么借势？"];
  }
  return ["今年哪几个月要重点留意？", "看看我今年的财运与机会", "感情和婚姻这块怎么看？"];
}

const STARTER_PROMPTS = [
  { tag: "事业", text: "1992年3月22日早8点女，今年换工作顺不顺？" },
  { tag: "感情", text: "最近感情很拧巴，不知道该不该继续，帮我看看" },
  { tag: "抉择", text: "1989年农历十月十五晚上9点男，适合创业还是打工？" },
];

export function ZiweiChatApp() {
  const [theme, setTheme] = useState<AstrolabeTheme>("xuan");
  const [savedChats, setSavedChats] = useState<SavedChat[]>([]);
  const [rememberedBirth, setRememberedBirth] = useState<ParsedBirthHint | null>(null);
  const [chatId, setChatId] = useState<string>("m-init");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [birthHint, setBirthHint] = useState<ParsedBirthHint | null>(null);
  const [partnerHint, setPartnerHint] = useState<ParsedBirthHint | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingCardId, setSavingCardId] = useState<string | null>(null);
  const [exportingChart, setExportingChart] = useState(false);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [birthSheetOpen, setBirthSheetOpen] = useState(false);
  const [activeLayer, setActiveLayer] = useState<HoroscopeLayer>("yearly");
  const [targetDate, setTargetDate] = useState<string>("2026-12-10");
  const [targetHour, setTargetHour] = useState<number>(12);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [mobileFocus, setMobileFocus] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const shouldStickBottomRef = useRef<boolean>(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      setTheme(loadAstrolabeTheme());
      setSavedChats(loadSavedChats());
      const remembered = loadRememberedBirth();
      setRememberedBirth(remembered);
      setBirthHint(remembered);
      setChatId(nextId("m"));
      setTargetDate(currentIsoDate());
      setTargetHour(new Date().getHours());
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  // 自动调整输入框高度（单行平滑长高至 5 行，不裁切不晃动）
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
  }, [input]);

  const activeChartBundle = useMemo(() => {
    if (!birthHint) return null;
    try {
      const profileInput = { ...birthHintToInput(birthHint), schoolConfig: DEFAULT_SCHOOL_CONFIG };
      const chart = computeFullZiwei(profileInput);
      const horoscope = computeFullHoroscope(profileInput, targetDate, targetHour);
      const patterns = detectClassicPatterns(chart);
      return { chart, horoscope, patterns };
    } catch {
      return null;
    }
  }, [birthHint, targetDate, targetHour]);

  const effectiveSelectedIndex = activeChartBundle
    ? selectedIndex !== null && selectedIndex >= 0 && selectedIndex < 12
      ? selectedIndex
      : activeChartBundle.chart.mingPalaceIndex
    : 0;
  const focusPalace = activeChartBundle
    ? activeChartBundle.chart.palaces[effectiveSelectedIndex] ??
      activeChartBundle.chart.palaces[activeChartBundle.chart.mingPalaceIndex]
    : null;

  const yearGanzhi = useMemo(() => getYearGanzhiLabel(targetDate), [targetDate]);
  const isInk = theme === "ink";
  const isEmpty = messages.length === 0;

  // 智能贴底：仅当用户停留在底部附近时跟随流式输出，向上翻阅历史时绝不强拉回底部
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickBottomRef.current = dist < 110;
  };

  useEffect(() => {
    if (messages.length > 0 && shouldStickBottomRef.current) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages, loading]);

  const saveCurrentChat = (
    nextMessages: ChatTurn[],
    targetChatId: string,
    nextBirth: ParsedBirthHint | null,
    nextPartner: ParsedBirthHint | null,
  ) => {
    const firstUser = nextMessages.find((m) => m.role === "user");
    if (!firstUser) return;
    const title = firstUser.content.trim().slice(0, 26);
    const updated: SavedChat = {
      id: targetChatId,
      title,
      updatedAt: new Date().toISOString(),
      birthHint: nextBirth,
      partnerHint: nextPartner,
      messages: nextMessages,
    };
    setSavedChats((prev) => {
      const next = [updated, ...prev.filter((c) => c.id !== targetChatId)].slice(0, 40);
      persistSavedChats(next);
      return next;
    });
  };

  const toggleTheme = () => {
    const next: AstrolabeTheme = isInk ? "xuan" : "ink";
    setTheme(next);
    saveAstrolabeTheme(next);
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setLoading(false);
    setChatId(nextId("m"));
    setMessages([]);
    setBirthHint(rememberedBirth);
    setPartnerHint(null);
    setSelectedIndex(null);
    setInput("");
    setMobileMenuOpen(false);
    shouldStickBottomRef.current = true;
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleClearRememberedBirth = () => {
    setRememberedBirth(null);
    saveRememberedBirth(null);
    if (isEmpty) setBirthHint(null);
  };

  const handleOpenChat = (chat: SavedChat) => {
    abortRef.current?.abort();
    setLoading(false);
    setChatId(chat.id);
    setMessages(chat.messages);
    setBirthHint(chat.birthHint ?? null);
    setPartnerHint(chat.partnerHint ?? null);
    setSelectedIndex(null);
    setMobileMenuOpen(false);
    shouldStickBottomRef.current = true;
  };

  const handleDeleteChat = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const next = savedChats.filter((c) => c.id !== id);
    setSavedChats(next);
    persistSavedChats(next);
    if (chatId === id) handleNewChat();
  };

  const stopReading = () => {
    abortRef.current?.abort();
    setLoading(false);
  };

  const sendQuestion = async (
    rawText: string,
    overrideBirth?: ParsedBirthHint | null,
    baseHistory?: ChatTurn[],
  ) => {
    const q = rawText.trim();
    if (!q || loading) return;

    const currentHistory = baseHistory ?? messages;
    const priorUserTexts = currentHistory.filter((m) => m.role === "user").map((m) => m.content);
    const seedSelf = overrideBirth ?? birthHint;
    const extracted = extractBirthFromConversation([...priorUserTexts, q], seedSelf);

    let nextBirth = overrideBirth ?? birthHint;
    let nextPartner = partnerHint;
    let castSummary: string | undefined;
    let synastryNote: string | undefined;
    let chartForPrompt = activeChartBundle?.chart ?? null;
    let horoForPrompt = activeChartBundle?.horoscope ?? null;

    if (extracted.complete) {
      const hadCastBanner = currentHistory.some((m) => Boolean(m.castSummary));
      const changed =
        !birthHint ||
        birthHint.date !== extracted.complete.date ||
        birthHint.hour !== extracted.complete.hour ||
        birthHint.minute !== extracted.complete.minute ||
        birthHint.gender !== extracted.complete.gender ||
        birthHint.calendar !== extracted.complete.calendar ||
        birthHint.cityName !== extracted.complete.cityName;

      if (changed || !chartForPrompt || !hadCastBanner) {
        try {
          const profInput = {
            ...birthHintToInput(extracted.complete),
            schoolConfig: DEFAULT_SCHOOL_CONFIG,
          };
          chartForPrompt = computeFullZiwei(profInput);
          horoForPrompt = computeFullHoroscope(profInput, targetDate, targetHour);
          const pats = detectClassicPatterns(chartForPrompt);
          nextBirth = extracted.complete;
          setBirthHint(extracted.complete);
          setRememberedBirth(extracted.complete);
          saveRememberedBirth(extracted.complete);
          setSelectedIndex(chartForPrompt.mingPalaceIndex);
          castSummary = [
            `${chartForPrompt.solarDate} ${chartForPrompt.shichen}`,
            `${chartForPrompt.gender}命`,
            chartForPrompt.fiveElements,
            chartForPrompt.trueSolar && extracted.complete.cityName ? `${extracted.complete.cityName}真太阳时` : "",
            pats[0]?.name ?? "",
          ]
            .filter(Boolean)
            .join(" · ");
        } catch {
          chartForPrompt = null;
          horoForPrompt = null;
        }
      }
    }

    // 若在对话中识别到第二人（伴侣/对象/合伙人），自动算双盘合盘，不覆盖本人命盘
    let partnerContext = "";
    const resolvedPartner = extracted.partner ?? nextPartner;
    if (chartForPrompt && resolvedPartner) {
      try {
        const partnerInput = {
          ...birthHintToInput(resolvedPartner),
          schoolConfig: DEFAULT_SCHOOL_CONFIG,
        };
        const chartB = computeFullZiwei(partnerInput);
        const synReport = computeSynastry(chartForPrompt, chartB, "couple");
        partnerContext = buildSynastryAiPrompt(chartForPrompt, chartB, synReport);
        nextPartner = resolvedPartner;
        setPartnerHint(resolvedPartner);
        if (extracted.partner && (!partnerHint || partnerHint.date !== extracted.partner.date)) {
          synastryNote = `已自动合盘 · 对方 ${chartB.solarDate} ${chartB.shichen}（${chartB.gender}命 · ${chartB.fiveElements}）`;
        }
      } catch {
        // ignore invalid partner date
      }
    }

    const partialNote = !chartForPrompt ? describePartialBirth(extracted.partial) : "";
    const systemContext = buildMasterSystemContext(
      chartForPrompt,
      horoForPrompt,
      partialNote,
      partnerContext || undefined,
    );

    const userTurn: ChatTurn = {
      id: nextId("u"),
      role: "user",
      content: q,
    };
    const assistantId = nextId("a");
    const placeholder: ChatTurn = {
      id: assistantId,
      role: "assistant",
      content: "",
      castSummary,
      synastryNote,
      statusText: chartForPrompt ? "先生正在观盘思量…" : "先生正在听你说…",
    };

    shouldStickBottomRef.current = true;
    const nextMessages = [...currentHistory, userTurn, placeholder];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    const historyForModel = [
      ...currentHistory
        .filter((m) => !m.error && m.content.trim())
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: q },
    ];

    const ac = new AbortController();
    abortRef.current = ac;

    let accText = "";
    let errText = "";

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          model: "kimi",
          ziweiMode: true,
          ziweiContext: systemContext,
          messages: historyForModel,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`暂时连不上先生（HTTP ${res.status}）`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const raw of lines) {
          if (!raw.trim()) continue;
          let ev: { type?: string; text?: string };
          try {
            ev = JSON.parse(raw);
          } catch {
            continue;
          }
          if (ev.type === "status" && ev.text) {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, statusText: ev.text } : m)),
            );
          } else if (ev.type === "text" && ev.text) {
            accText += ev.text;
            const snapshot = accText;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: snapshot, statusText: undefined } : m,
              ),
            );
          } else if (ev.type === "text_replace") {
            accText = ev.text ?? "";
            const snapshot = accText;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: snapshot, statusText: undefined } : m,
              ),
            );
          } else if (ev.type === "error" && ev.text) {
            errText = ev.text;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, error: ev.text, statusText: undefined } : m,
              ),
            );
          }
        }
      }

      const finalMessages = nextMessages.map((m) =>
        m.id === assistantId
          ? { ...m, content: accText, error: errText || undefined, statusText: undefined }
          : m,
      );
      setMessages(finalMessages);
      if (accText.trim()) saveCurrentChat(finalMessages, chatId, nextBirth, nextPartner);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, statusText: undefined, error: m.content ? undefined : "已暂停推演" }
              : m,
          ),
        );
      } else {
        const msg = err instanceof Error ? err.message : "出了点小状况，稍后再试试。";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, error: msg, statusText: undefined } : m,
          ),
        );
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setLoading(false);
    }
  };

  const handleRetryTurn = (assistantIdx: number) => {
    const prevUser = messages[assistantIdx - 1];
    if (!prevUser || prevUser.role !== "user") return;
    const base = messages.slice(0, assistantIdx - 1);
    void sendQuestion(prevUser.content, undefined, base);
  };

  const handleQuickBirthSubmit = (hint: ParsedBirthHint, spoken: string) => {
    setBirthSheetOpen(false);
    setBirthHint(hint);
    setRememberedBirth(hint);
    saveRememberedBirth(hint);
    if (!isEmpty) {
      void sendQuestion(`我的生辰是${spoken}，请帮我结合刚才的问题细看。`, hint);
    }
  };

  const copyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSaveVerdictCard = async (m: ChatTurn, question: string) => {
    if (savingCardId) return;
    setSavingCardId(m.id);
    try {
      const blob = await renderVerdictCardPng({
        question,
        answerMarkdown: m.content,
        castSummary: m.castSummary,
        yearGanzhi,
        isInk,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `紫微先生签文-${targetDate}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setSavingCardId(null);
    }
  };

  const handleExportChartPng = async () => {
    if (!activeChartBundle || exportingChart) return;
    setExportingChart(true);
    try {
      const blob = await renderAstrolabePng({
        chart: activeChartBundle.chart,
        horoscope: activeChartBundle.horoscope,
        activeLayer,
        selectedIndex: effectiveSelectedIndex,
        showFlyingLines: true,
        theme,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `紫微原盘-${activeChartBundle.chart.solarDate}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setExportingChart(false);
    }
  };

  // 传统朱砂双框印章组件
  const chopSeal = (size: "sm" | "lg") => {
    const dim = size === "lg" ? "h-14 w-14 rounded-2xl text-[24px]" : "h-8 w-8 rounded-xl text-[15px]";
    const innerInset = size === "lg" ? "inset-[4px] rounded-[12px]" : "inset-[2.5px] rounded-[8.5px]";
    return (
      <div
        className={`relative flex items-center justify-center font-serif-cn font-bold select-none shadow-sm ${dim} ${
          isInk
            ? "bg-gradient-to-br from-[#F0D28E] to-[#C89F4E] text-[#11141C]"
            : "bg-gradient-to-br from-[#A82E2F] to-[#841F20] text-[#FCF8F0]"
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute border ${innerInset} ${
            isInk ? "border-[#11141C]/25" : "border-[#FCF8F0]/35"
          }`}
        />
        微
      </div>
    );
  };

  // 极简侧边栏：品牌、新聊、往期记录、本人记忆生辰管理、昼夜切换
  const sidebarBody = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          {chopSeal("sm")}
          <div>
            <div className="font-serif-cn text-[15px] font-bold leading-none tracking-wide">
              紫微先生
            </div>
            <div className="mt-1 text-[10.5px] opacity-50">{yearGanzhi} · 坐堂断事</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="关闭菜单"
          className="lg:hidden rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <button
        type="button"
        onClick={handleNewChat}
        className={`mt-5 flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-[13px] font-medium cursor-pointer transition ${
          isInk
            ? "border-white/10 bg-[#171B26] hover:border-[#EBC87D]/40 text-slate-100"
            : "border-[#E3DDD0] bg-white hover:border-[#9E2A2B]/35 text-[#2C2520] shadow-2xs"
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="w-4 h-4" />
          新开一聊
        </span>
      </button>

      <div className="mt-6 flex-1 overflow-y-auto space-y-1">
        <div className="px-2 pb-1.5 text-[11px] opacity-45">往期对话</div>
        {savedChats.length > 0 ? (
          savedChats.map((c) => (
            <div
              key={c.id}
              onClick={() => handleOpenChat(c)}
              className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] cursor-pointer transition ${
                c.id === chatId
                  ? isInk
                    ? "bg-white/[0.08] text-slate-100 font-medium"
                    : "bg-[#EAE4D8] text-[#2C2520] font-medium"
                  : "opacity-80 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">{c.title}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] opacity-45">
                  <span>{formatShortDate(c.updatedAt)}</span>
                  {c.birthHint && <span>· {c.birthHint.date.slice(0, 4)}{c.birthHint.gender}</span>}
                </div>
              </div>
              <button
                type="button"
                aria-label="删除对话"
                onClick={(e) => handleDeleteChat(c.id, e)}
                className="opacity-45 lg:opacity-0 lg:group-hover:opacity-65 hover:!opacity-100 p-1 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        ) : (
          <p className="px-2 py-1 text-[11.5px] opacity-45 leading-relaxed">
            聊过的事会自动留在这里，方便回头再问。
          </p>
        )}
      </div>

      {/* 已记住的生辰小条（仅侧栏内静默管理，不污染首页） */}
      {rememberedBirth && (
        <div
          className={`mt-3 rounded-xl border px-3 py-2 text-[11.5px] space-y-1 ${
            isInk ? "border-white/[0.08] bg-white/[0.03]" : "border-[#E4DDD0] bg-[#FAF7F1]"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="opacity-55">已记住生辰</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setBirthSheetOpen(true);
                }}
                className={`cursor-pointer ${isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"}`}
              >
                修改
              </button>
              <button
                type="button"
                onClick={handleClearRememberedBirth}
                className="opacity-50 hover:opacity-100 cursor-pointer"
              >
                清除
              </button>
            </div>
          </div>
          <div className="font-mono text-[11px] opacity-80 truncate">
            {rememberedBirth.calendar === "lunar" ? "农历 " : ""}
            {rememberedBirth.date} {String(rememberedBirth.hour).padStart(2, "0")}:
            {String(rememberedBirth.minute).padStart(2, "0")} · {rememberedBirth.gender}
            {rememberedBirth.cityName ? ` · ${rememberedBirth.cityName}` : ""}
          </div>
        </div>
      )}

      <div
        className={`mt-3 flex items-center justify-between border-t pt-3 px-1.5 text-[11px] ${
          isInk ? "border-white/[0.08] text-slate-500" : "border-[#E3DDD0] text-[#8C8275]"
        }`}
      >
        <span>本机排盘 · 隐私不出门</span>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="切换昼夜模式"
          className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          {isInk ? <Sun className="w-3.5 h-3.5 text-[#EBC87D]" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  // 纯净输入框：零下拉、零开关、自动长高、安全区适配
  const composerBox = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendQuestion(input);
      }}
      className={`w-full rounded-[24px] border transition-all ${
        isInk
          ? "border-white/12 bg-[#161A24] focus-within:border-[#EBC87D]/50 shadow-xl shadow-black/30"
          : "border-[#E2DBD0] bg-white focus-within:border-[#9E2A2B]/45 shadow-[0_8px_32px_rgba(44,37,32,0.06)]"
      }`}
    >
      <div className="flex items-end gap-2 pl-4 pr-2.5 py-2.5">
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendQuestion(input);
            }
          }}
          placeholder="报上生辰与性别，或直接说你想问的事…"
          className={`max-h-[136px] min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-[15px] leading-[1.55] outline-none ${
            isInk ? "text-slate-100 placeholder:text-slate-500" : "text-[#2C2520] placeholder:text-[#9D9386]"
          }`}
        />

        {loading ? (
          <button
            type="button"
            onClick={stopReading}
            aria-label="停一下"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#A4243B] text-white cursor-pointer transition hover:opacity-90"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="发送"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer transition disabled:opacity-25 ${
              isInk
                ? "bg-[#EBC87D] text-[#0E1117] hover:bg-[#F3D89A]"
                : "bg-[#9E2A2B] text-[#FCF9F3] hover:bg-[#882223]"
            }`}
          >
            <ArrowUp className="w-4 h-4 stroke-[2.3]" />
          </button>
        )}
      </div>
    </form>
  );

  const lastTurn = messages[messages.length - 1];
  const lastUserTurn = [...messages].reverse().find((m) => m.role === "user");
  const followUpSuggestions =
    !loading && lastTurn?.role === "assistant" && lastTurn.content && !lastTurn.error
      ? buildFollowUps(lastUserTurn?.content ?? "", Boolean(activeChartBundle))
      : [];

  return (
    <div
      className={`${isEmpty ? "min-h-dvh" : "h-dvh overflow-hidden"} w-full overflow-x-hidden flex transition-colors duration-200 ${
        isInk
          ? "bg-[#0D1017] text-slate-100 bg-[radial-gradient(ellipse_at_60%_0%,rgba(235,200,125,0.06),transparent_55%)]"
          : "bg-[#FAF8F4] text-[#2C2520] bg-[radial-gradient(ellipse_at_55%_0%,rgba(182,144,92,0.10),transparent_58%)]"
      }`}
    >
      {/* 桌面常驻轻侧栏 */}
      <aside
        className={`hidden lg:flex w-[240px] shrink-0 flex-col border-r px-4 py-6 sticky top-0 h-dvh ${
          isInk ? "border-[#1D2230] bg-[#11141D]" : "border-[#EAE4D9] bg-[#F3EFE7]"
        }`}
      >
        {sidebarBody}
      </aside>

      {/* 手机侧栏抽屉 */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-black/45 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className={`h-full w-[276px] max-w-[82vw] border-r px-4 py-5 shadow-2xl ${
              isInk ? "border-[#1D2230] bg-[#11141D]" : "border-[#EAE4D9] bg-[#F3EFE7]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarBody}
          </div>
        </div>
      )}

      {/* 右侧主对话舞台 */}
      <div className={`flex flex-1 flex-col min-w-0 relative ${isEmpty ? "min-h-dvh" : "h-dvh overflow-hidden"}`}>
        {/* 手机极简顶栏 */}
        <header
          className={`lg:hidden sticky top-0 z-20 flex h-[52px] items-center justify-between px-3 border-b backdrop-blur-md ${
            isInk ? "border-[#1D2230] bg-[#0D1017]/90" : "border-[#EFEAE0] bg-[#FAF8F4]/90"
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="打开菜单"
            className="rounded-lg p-2 cursor-pointer active:scale-95 transition"
          >
            <Menu className="w-5 h-5" />
          </button>

          <span className="font-serif-cn text-[15.5px] font-bold tracking-[0.12em]">紫微先生</span>

          <button
            type="button"
            onClick={handleNewChat}
            aria-label="新开一聊"
            className="rounded-lg p-2 cursor-pointer active:scale-95 transition"
          >
            <Plus className="w-5 h-5" />
          </button>
        </header>

        {/* 桌面右上角极轻昼夜切换 */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="切换昼夜模式"
          className={`hidden lg:inline-flex fixed top-5 right-6 z-20 rounded-full border p-2 cursor-pointer transition ${
            isInk
              ? "border-white/10 bg-[#151923] text-[#EBC87D] hover:border-white/25"
              : "border-[#E5DFD3] bg-white/90 text-[#6B6257] hover:border-[#CFC7B8]"
          }`}
        >
          {isInk ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {isEmpty ? (
          /* 欢迎页：双框朱砂印、岁次题款、一句问候、纯净输入框、三句自然开场 */
          <main className="mx-auto flex w-full max-w-[660px] flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
            <div className="mb-4">{chopSeal("lg")}</div>

            <div
              className={`mb-2.5 text-[11.5px] font-serif-cn tracking-[0.22em] ${
                isInk ? "text-[#EBC87D]/75" : "text-[#9E2A2B]/75"
              }`}
            >
              {yearGanzhi} · 坐堂观盘
            </div>

            <h1 className="font-serif-cn text-[27px] sm:text-[34px] font-bold tracking-wide text-center leading-tight">
              坐下聊，想问什么？
            </h1>
            <p
              className={`mt-2.5 mb-7 text-center text-[13.5px] sm:text-[14.5px] max-w-[440px] leading-relaxed ${
                isInk ? "text-slate-400" : "text-[#7A7064]"
              }`}
            >
              报上你的出生年月日时和性别，或者直接说说眼下拿不准的事。
            </p>

            {/* 老访客回访时静默沿用生辰，可一键清除给别人算 */}
            {birthHint && (
              <div
                className={`mb-3 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11.5px] ${
                  isInk
                    ? "border-white/10 bg-[#151923] text-slate-300"
                    : "border-[#E5DDD0] bg-white/80 text-[#685E52]"
                }`}
              >
                <span>
                  沿用生辰 · {birthHint.calendar === "lunar" ? "农历" : ""}
                  {birthHint.date} {String(birthHint.hour).padStart(2, "0")}:
                  {String(birthHint.minute).padStart(2, "0")} {birthHint.gender}命
                </span>
                <button
                  type="button"
                  onClick={() => setBirthHint(null)}
                  title="为其他人算"
                  aria-label="本次不沿用生辰"
                  className="opacity-55 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {composerBox}

            <div className="mt-5 w-full flex flex-col sm:grid sm:grid-cols-3 gap-2.5">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.text}
                  type="button"
                  onClick={() => void sendQuestion(item.text)}
                  className={`group flex flex-col justify-between gap-1.5 rounded-2xl border px-3.5 py-3 text-left cursor-pointer transition active:scale-[0.99] ${
                    isInk
                      ? "border-white/[0.08] bg-[#141822]/90 text-slate-300 hover:border-[#EBC87D]/35"
                      : "border-[#E8E1D5] bg-white/75 text-[#494037] hover:border-[#9E2A2B]/35 hover:bg-white shadow-2xs"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-serif-cn font-semibold tracking-wider ${
                        isInk ? "text-[#EBC87D]/85" : "text-[#9E2A2B]/80"
                      }`}
                    >
                      {item.tag}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-30 group-hover:opacity-85 transition" />
                  </div>
                  <span className="text-[13px] leading-[1.55]">{item.text}</span>
                </button>
              ))}
            </div>
          </main>
        ) : (
          /* 纯净对话流 */
          <main className="flex flex-1 flex-col min-h-0">
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 pt-5 pb-8 sm:px-6 sm:py-8"
            >
              <div className="mx-auto max-w-[660px] space-y-6">
                {messages.map((m, idx) => {
                  if (m.role === "user") {
                    return (
                      <div key={m.id} className={`flex justify-end ${idx > 0 ? "pt-2" : ""}`}>
                        <div
                          className={`max-w-[85%] rounded-2xl rounded-tr-md px-4 py-2.5 text-[15px] leading-[1.65] ${
                            isInk ? "bg-[#1C2230] text-slate-100" : "bg-[#EFEBE2] text-[#2C2520]"
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  }

                  const prevUserText = messages[idx - 1]?.content ?? "";
                  return (
                    <article
                      key={m.id}
                      className={`space-y-3 pb-5 border-b last:border-b-0 ${
                        isInk ? "border-white/[0.06]" : "border-[#ECE6DA]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-lg font-serif-cn text-[12px] font-bold ${
                              isInk ? "bg-[#EBC87D]/20 text-[#EBC87D]" : "bg-[#9E2A2B]/12 text-[#9E2A2B]"
                            }`}
                          >
                            微
                          </span>
                          <span className="font-serif-cn text-[13.5px] font-semibold opacity-80">
                            紫微先生
                          </span>
                        </div>

                        {m.castSummary && activeChartBundle && (
                          <button
                            type="button"
                            onClick={() => setChartModalOpen(true)}
                            className={`inline-flex items-center gap-0.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium cursor-pointer transition ${
                              isInk
                                ? "border-[#EBC87D]/30 bg-[#EBC87D]/10 text-[#EBC87D]"
                                : "border-[#9E2A2B]/25 bg-[#9E2A2B]/[0.06] text-[#9E2A2B]"
                            }`}
                          >
                            看原盘
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {m.castSummary && activeChartBundle && (
                        <div
                          className={`text-[12px] leading-snug ${
                            isInk ? "text-slate-400" : "text-[#8A7F72]"
                          }`}
                        >
                          已起盘 · {m.castSummary}
                        </div>
                      )}

                      {m.synastryNote && (
                        <div
                          className={`inline-flex items-center rounded-lg px-2.5 py-1 text-[11.5px] ${
                            isInk
                              ? "bg-[#52B788]/12 text-[#74C69D]"
                              : "bg-[#2D6A4F]/10 text-[#2D6A4F]"
                          }`}
                        >
                          {m.synastryNote}
                        </div>
                      )}

                      {/* 优雅的思考墨点指示器 */}
                      {m.statusText && !m.content && (
                        <div className="flex items-center gap-2 py-1.5 text-[13.5px] opacity-60">
                          <span className="inline-flex gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.25s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.12s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-current animate-bounce" />
                          </span>
                          <span>{m.statusText}</span>
                        </div>
                      )}

                      {m.error && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                          <span>{m.error}</span>
                          <button
                            type="button"
                            onClick={() => handleRetryTurn(idx)}
                            className="inline-flex items-center gap-1 rounded-lg border border-current/30 px-2 py-1 font-medium cursor-pointer shrink-0"
                          >
                            <RotateCcw className="w-3 h-3" />
                            重问一遍
                          </button>
                        </div>
                      )}

                      {m.content && <MasterMarkdown content={m.content} isInk={isInk} />}

                      {m.content && !loading && (
                        <div className="flex flex-wrap items-center gap-4 pt-1.5 text-[12px] opacity-60">
                          <button
                            type="button"
                            onClick={() => void copyAnswer(m.id, m.content)}
                            className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer"
                          >
                            {copiedId === m.id ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedId === m.id ? "已复制" : "复制"}
                          </button>
                          {activeChartBundle && (
                            <button
                              type="button"
                              disabled={savingCardId === m.id}
                              onClick={() => void handleSaveVerdictCard(m, prevUserText)}
                              className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer disabled:opacity-40"
                            >
                              <ImageIcon className="w-3.5 h-3.5" />
                              {savingCardId === m.id ? "生成中…" : "存签文"}
                            </button>
                          )}
                          {activeChartBundle && (
                            <button
                              type="button"
                              onClick={() => setChartModalOpen(true)}
                              className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer"
                            >
                              <LayoutGrid className="w-3.5 h-3.5" />
                              看原盘
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}

                {/* 顺着聊下去的轻巧追问胶囊（未起盘时附「快速报生辰」底抽屉入口） */}
                {followUpSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {!activeChartBundle && (
                      <button
                        type="button"
                        onClick={() => setBirthSheetOpen(true)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium cursor-pointer transition ${
                          isInk
                            ? "border-[#EBC87D]/40 bg-[#EBC87D]/12 text-[#EBC87D]"
                            : "border-[#9E2A2B]/30 bg-[#9E2A2B]/[0.07] text-[#9E2A2B]"
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        点此快速报生辰
                      </button>
                    )}
                    {followUpSuggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void sendQuestion(s)}
                        className={`rounded-full border px-3.5 py-1.5 text-[12.5px] cursor-pointer transition ${
                          isInk
                            ? "border-white/10 bg-[#151923] text-slate-300 hover:border-[#EBC87D]/40"
                            : "border-[#E5DDD0] bg-white/80 text-[#53493E] hover:border-[#9E2A2B]/35 hover:bg-white"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                <div ref={scrollEndRef} />
              </div>
            </div>

            {/* 吸底安全区输入框 */}
            <div
              className={`sticky bottom-0 px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 ${
                isInk
                  ? "bg-gradient-to-t from-[#0D1017] via-[#0D1017]/95 to-transparent"
                  : "bg-gradient-to-t from-[#FAF8F4] via-[#FAF8F4]/95 to-transparent"
              }`}
            >
              <div className="mx-auto max-w-[660px]">{composerBox}</div>
            </div>
          </main>
        )}
      </div>

      {/* 按需呼出的极简「报生辰」底抽屉（仅在用户主动点击时出现） */}
      <QuickBirthSheet
        key={birthSheetOpen ? `qb-${birthHint?.date ?? "new"}` : "qb-closed"}
        open={birthSheetOpen}
        isInk={isInk}
        initial={birthHint}
        onClose={() => setBirthSheetOpen(false)}
        onSubmit={handleQuickBirthSubmit}
      />

      {/* 按需呼出的 4×4 交互原盘弹层 */}
      {chartModalOpen && activeChartBundle && focusPalace && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] sm:p-4"
          onClick={() => setChartModalOpen(false)}
        >
          <div
            className={`flex max-h-[94dvh] w-full max-w-[960px] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border shadow-2xl ${
              isInk ? "border-[#232938] bg-[#0D1017]" : "border-[#E0D6C3] bg-[#F3EDE2]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`flex items-center justify-between gap-2 border-b px-3 sm:px-4 py-2.5 text-xs ${
                isInk ? "border-[#222836] bg-[#11141C]" : "border-[#E0D6C3] bg-[#FCF9F3]"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="font-serif-cn font-bold text-[13px]">原盘星象</span>
                <button
                  type="button"
                  disabled={exportingChart}
                  onClick={() => void handleExportChartPng()}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                    isInk ? "border-white/10" : "border-[#DFD5C2]"
                  }`}
                >
                  <Download className="w-3 h-3" />
                  {exportingChart ? "存图中…" : "存盘图"}
                </button>
                <div className="inline-flex sm:hidden rounded-lg border border-stone-300 dark:border-white/10 p-0.5">
                  <button
                    type="button"
                    onClick={() => setMobileFocus(false)}
                    className={`rounded px-1.5 py-0.5 text-[10.5px] ${!mobileFocus ? "bg-[#9E2A2B] text-white" : "opacity-65"}`}
                  >
                    <LayoutGrid className="w-3 h-3 inline mr-0.5" />全盘
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileFocus(true)}
                    className={`rounded px-1.5 py-0.5 text-[10.5px] ${mobileFocus ? "bg-[#9E2A2B] text-white" : "opacity-65"}`}
                  >
                    <SquareMenu className="w-3 h-3 inline mr-0.5" />单宫
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChartModalOpen(false)}
                aria-label="关闭原盘"
                className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden sm:p-3 space-y-2.5">
              {mobileFocus ? (
                <div className="sm:hidden p-2">
                  <MobilePalaceReader
                    chart={activeChartBundle.chart}
                    horoscope={activeChartBundle.horoscope}
                    activeLayer={activeLayer}
                    selectedIndex={effectiveSelectedIndex}
                    onSelectPalace={(idx) => setSelectedIndex(idx)}
                    theme={theme}
                  />
                </div>
              ) : null}

              <div className={mobileFocus ? "hidden sm:block" : "block"}>
                <AstrolabeGrid
                  chart={activeChartBundle.chart}
                  horoscope={activeChartBundle.horoscope}
                  activeLayer={activeLayer}
                  selectedIndex={effectiveSelectedIndex}
                  onSelectPalace={(idx) => setSelectedIndex(idx)}
                  showFlyingLines={true}
                  showAdjectiveStars={true}
                  theme={theme}
                />
              </div>

              <div className="px-2 pb-2 sm:px-0 sm:pb-0">
                <HoroscopeBar
                  chart={activeChartBundle.chart}
                  horoscope={activeChartBundle.horoscope}
                  activeLayer={activeLayer}
                  onChangeLayer={setActiveLayer}
                  targetDate={targetDate}
                  targetHour={targetHour}
                  onChangeDate={setTargetDate}
                  onChangeHour={setTargetHour}
                  onSelectPalace={(idx) => setSelectedIndex(idx)}
                  theme={theme}
                />
              </div>
            </div>

            <div
              className={`flex items-center justify-between gap-2 border-t px-4 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))] text-xs ${
                isInk ? "border-[#222836] bg-[#11141C]" : "border-[#E0D6C3] bg-[#FCF9F3]"
              }`}
            >
              <span className="font-serif-cn truncate">
                已点：<strong>{focusPalace.name}</strong>[{focusPalace.heavenlyStem}
                {focusPalace.earthlyBranch}]
              </span>
              <button
                type="button"
                onClick={() => {
                  setChartModalOpen(false);
                  void sendQuestion(
                    `先生，顺便帮我细看一下我的「${focusPalace.name}」，今年这里有什么讲究？`,
                  );
                }}
                className={`rounded-xl px-3.5 py-1.5 font-serif-cn font-bold cursor-pointer shrink-0 ${
                  isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
                }`}
              >
                问先生这一宫
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
