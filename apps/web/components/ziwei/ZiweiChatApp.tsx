"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  LayoutGrid,
  Menu,
  Moon,
  Plus,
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
  computeFullHoroscope,
  computeFullZiwei,
  extractBirthFromConversation,
  loadAstrolabeTheme,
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

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  castSummary?: string;
  statusText?: string;
  error?: string;
};

type SavedChat = {
  id: string;
  title: string;
  updatedAt: string;
  birthHint?: ParsedBirthHint | null;
  messages: ChatTurn[];
};

const CHATS_STORAGE_KEY = "jl_ziwei_master_chats_v2";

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

function currentIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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

const STARTER_PROMPTS = [
  "1992年3月22日早8点女，今年换工作顺不顺？",
  "最近感情很拧巴，不知道该不该继续，帮我看看",
  "1989年农历十月十五晚上9点男，适合创业还是打工？",
];

export function ZiweiChatApp() {
  const [theme, setTheme] = useState<AstrolabeTheme>("xuan");
  const [savedChats, setSavedChats] = useState<SavedChat[]>([]);
  const [chatId, setChatId] = useState<string>("m-init");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [birthHint, setBirthHint] = useState<ParsedBirthHint | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [activeLayer, setActiveLayer] = useState<HoroscopeLayer>("yearly");
  const [targetDate, setTargetDate] = useState<string>("2026-12-09");
  const [targetHour, setTargetHour] = useState<number>(12);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [mobileFocus, setMobileFocus] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      setTheme(loadAstrolabeTheme());
      setSavedChats(loadSavedChats());
      setChatId(nextId("m"));
      setTargetDate(currentIsoDate());
      setTargetHour(new Date().getHours());
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  // 只有在对话里真正拿到生辰之后，才在后台静默起盘
  const activeChartBundle = useMemo(() => {
    if (!birthHint) return null;
    try {
      const profileInput = { ...birthHintToInput(birthHint), schoolConfig: DEFAULT_SCHOOL_CONFIG };
      const chart = computeFullZiwei(profileInput);
      const horoscope = computeFullHoroscope(profileInput, targetDate, targetHour);
      return { chart, horoscope };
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

  const isInk = theme === "ink";
  const isEmpty = messages.length === 0;

  useEffect(() => {
    if (messages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, loading]);

  const saveCurrentChat = (
    nextMessages: ChatTurn[],
    targetChatId: string,
    nextBirth: ParsedBirthHint | null,
  ) => {
    const firstUser = nextMessages.find((m) => m.role === "user");
    if (!firstUser) return;
    const title = firstUser.content.trim().slice(0, 26);
    const updated: SavedChat = {
      id: targetChatId,
      title,
      updatedAt: new Date().toISOString(),
      birthHint: nextBirth,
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
    setBirthHint(null);
    setSelectedIndex(null);
    setInput("");
    setMobileMenuOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleOpenChat = (chat: SavedChat) => {
    abortRef.current?.abort();
    setLoading(false);
    setChatId(chat.id);
    setMessages(chat.messages);
    setBirthHint(chat.birthHint ?? null);
    setSelectedIndex(null);
    setMobileMenuOpen(false);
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

  const sendQuestion = async (rawText: string) => {
    const q = rawText.trim();
    if (!q || loading) return;

    // 跨本轮和之前轮次静默提取生辰（单句完整或分轮补齐皆可）
    const priorUserTexts = messages.filter((m) => m.role === "user").map((m) => m.content);
    const extracted = extractBirthFromConversation([...priorUserTexts, q]);

    let nextBirth = birthHint;
    let castSummary: string | undefined;
    let chartForPrompt = activeChartBundle?.chart ?? null;
    let horoForPrompt = activeChartBundle?.horoscope ?? null;

    if (extracted.complete) {
      const changed =
        !birthHint ||
        birthHint.date !== extracted.complete.date ||
        birthHint.hour !== extracted.complete.hour ||
        birthHint.minute !== extracted.complete.minute ||
        birthHint.gender !== extracted.complete.gender ||
        birthHint.calendar !== extracted.complete.calendar ||
        birthHint.cityName !== extracted.complete.cityName;

      if (changed || !chartForPrompt) {
        try {
          const profInput = {
            ...birthHintToInput(extracted.complete),
            schoolConfig: DEFAULT_SCHOOL_CONFIG,
          };
          chartForPrompt = computeFullZiwei(profInput);
          horoForPrompt = computeFullHoroscope(profInput, targetDate, targetHour);
          nextBirth = extracted.complete;
          setBirthHint(extracted.complete);
          setSelectedIndex(chartForPrompt.mingPalaceIndex);
          castSummary = `${chartForPrompt.solarDate} ${chartForPrompt.shichen} · ${chartForPrompt.gender}命 · ${chartForPrompt.fiveElements}${chartForPrompt.trueSolar && extracted.complete.cityName ? ` · ${extracted.complete.cityName}真太阳时` : ""}`;
        } catch {
          // 极端无效日期（如 2 月 30 日）退回让先生温和提醒核对日期
          chartForPrompt = null;
          horoForPrompt = null;
        }
      }
    }

    const partialNote = !chartForPrompt ? describePartialBirth(extracted.partial) : "";
    const systemContext = buildMasterSystemContext(chartForPrompt, horoForPrompt, partialNote);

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
      statusText: chartForPrompt ? "先生正在看盘思量…" : "先生正在听你说…",
    };

    const nextMessages = [...messages, userTurn, placeholder];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    const historyForModel = [
      ...messages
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
      if (accText.trim()) saveCurrentChat(finalMessages, chatId, nextBirth);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, statusText: undefined } : m)),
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

  const copyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  // 极简侧边栏：只有品牌、新对话、往期记录、昼夜切换，零工具栏负担
  const sidebarBody = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-xl font-serif-cn text-[15px] font-bold shadow-xs ${
              isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
            }`}
          >
            微
          </div>
          <div>
            <div className="font-serif-cn text-[15px] font-bold leading-none tracking-wide">
              紫微先生
            </div>
            <div className="mt-1 text-[10.5px] opacity-50">坐堂观盘 · 谈人论事</div>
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
              className={`group flex items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-[12.5px] cursor-pointer transition ${
                c.id === chatId
                  ? isInk
                    ? "bg-white/[0.08] text-slate-100 font-medium"
                    : "bg-[#EAE4D8] text-[#2C2520] font-medium"
                  : "opacity-75 hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
              }`}
            >
              <span className="truncate">{c.title}</span>
              <button
                type="button"
                aria-label="删除对话"
                onClick={(e) => handleDeleteChat(c.id, e)}
                className="opacity-0 group-hover:opacity-65 hover:!opacity-100 p-0.5 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        ) : (
          <p className="px-2 py-1 text-[11.5px] opacity-45 leading-relaxed">
            聊过的事会自动留在这里，方便以后回头再问。
          </p>
        )}
      </div>

      <div
        className={`mt-4 flex items-center justify-between border-t pt-3 px-1.5 text-[11px] ${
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

  // 纯净输入框：零下拉、零开关、零按钮堆砌，只有一个发送键
  const composerBox = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendQuestion(input);
      }}
      className={`w-full rounded-[22px] border transition-shadow ${
        isInk
          ? "border-white/12 bg-[#161A24] focus-within:border-[#EBC87D]/45 shadow-lg shadow-black/25"
          : "border-[#E4DFD4] bg-white focus-within:border-[#9E2A2B]/40 shadow-[0_6px_28px_rgba(44,37,32,0.05)]"
      }`}
    >
      <div className="flex items-end gap-2 px-4 py-3">
        <textarea
          ref={textareaRef}
          rows={isEmpty ? 2 : 1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendQuestion(input);
            }
          }}
          placeholder="报上生辰与性别，或直接说你眼下想问的事…"
          className={`max-h-40 flex-1 resize-none bg-transparent py-1 text-[15px] leading-relaxed outline-none ${
            isInk ? "text-slate-100 placeholder:text-slate-500" : "text-[#2C2520] placeholder:text-[#9E9589]"
          }`}
        />

        {loading ? (
          <button
            type="button"
            onClick={stopReading}
            aria-label="停一下"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#A4243B] text-white cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="发送"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer transition disabled:opacity-25 ${
              isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
            }`}
          >
            <ArrowUp className="w-4 h-4 stroke-[2.2]" />
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div
      className={`min-h-dvh w-full overflow-x-hidden flex transition-colors duration-200 ${
        isInk ? "bg-[#0E1117] text-slate-100" : "bg-[#FAF9F6] text-[#2C2520]"
      }`}
    >
      {/* 桌面常驻轻侧栏 */}
      <aside
        className={`hidden lg:flex w-[236px] shrink-0 flex-col border-r px-4 py-6 sticky top-0 h-dvh ${
          isInk ? "border-[#1E2330] bg-[#12151E]" : "border-[#EAE5DA] bg-[#F3F0E9]"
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
            className={`h-full w-[272px] max-w-[82vw] border-r px-4 py-5 shadow-2xl ${
              isInk ? "border-[#1E2330] bg-[#12151E]" : "border-[#EAE5DA] bg-[#F3F0E9]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarBody}
          </div>
        </div>
      )}

      {/* 右侧主对话区 */}
      <div className="flex flex-1 flex-col min-w-0 min-h-dvh relative">
        {/* 手机极简顶栏（仅菜单 + 先生名号 + 新聊） */}
        <header
          className={`lg:hidden sticky top-0 z-20 flex h-[52px] items-center justify-between px-3 border-b backdrop-blur-md ${
            isInk ? "border-[#1E2330] bg-[#0E1117]/90" : "border-[#EFECE4] bg-[#FAF9F6]/90"
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="打开菜单"
            className="rounded-lg p-2 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <span className="font-serif-cn text-[15px] font-bold tracking-wider">紫微先生</span>

          <button
            type="button"
            onClick={handleNewChat}
            aria-label="新开一聊"
            className="rounded-lg p-2 cursor-pointer"
          >
            <Plus className="w-5 h-5" />
          </button>
        </header>

        {/* 桌面右上角极轻昼夜钮 */}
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
          /* 欢迎页：一印、一句问候、一个纯净对话框、三句自然开场 */
          <main className="mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
            <div
              className={`mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border font-serif-cn text-[24px] font-bold shadow-xs ${
                isInk
                  ? "border-[#EBC87D]/30 bg-[#161A24] text-[#EBC87D]"
                  : "border-[#E4D9C7] bg-white text-[#9E2A2B]"
              }`}
            >
              微
            </div>

            <h1 className="font-serif-cn text-[28px] sm:text-[34px] font-bold tracking-wide text-center leading-tight">
              坐下聊，想问什么？
            </h1>
            <p
              className={`mt-3 mb-8 text-center text-[13.5px] sm:text-[14.5px] max-w-[460px] leading-relaxed ${
                isInk ? "text-slate-400" : "text-[#7D7468]"
              }`}
            >
              告诉我你的出生年月日时和性别，或者直接说说眼下拿不准的事。
            </p>

            {composerBox}

            <div className="mt-6 w-full flex flex-col sm:grid sm:grid-cols-3 gap-2.5">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendQuestion(prompt)}
                  className={`group flex items-start justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left text-[12.5px] leading-relaxed cursor-pointer transition ${
                    isInk
                      ? "border-white/[0.08] bg-[#141822] text-slate-300 hover:border-[#EBC87D]/35"
                      : "border-[#E8E2D7] bg-white/80 text-[#4F473E] hover:border-[#9E2A2B]/35 hover:bg-white"
                  }`}
                >
                  <span>{prompt}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 mt-0.5 shrink-0 opacity-35 group-hover:opacity-90 transition" />
                </button>
              ))}
            </div>
          </main>
        ) : (
          /* 纯净对话流 */
          <main className="flex flex-1 flex-col min-h-0">
            <div className="flex-1 overflow-y-auto px-4 pt-5 pb-10 sm:px-6 sm:py-8">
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

                      {/* 只有真正识别出生辰并起盘后，静默记录一行盘面摘要 */}
                      {m.castSummary && activeChartBundle && (
                        <div
                          className={`text-[12px] leading-snug ${
                            isInk ? "text-slate-400" : "text-[#8A7F72]"
                          }`}
                        >
                          已起盘 · {m.castSummary}
                        </div>
                      )}

                      {m.statusText && !m.content && (
                        <div className="text-[13.5px] opacity-55 animate-pulse py-1">{m.statusText}</div>
                      )}

                      {m.error && (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                          {m.error}
                        </div>
                      )}

                      {m.content && <MasterMarkdown content={m.content} isInk={isInk} />}

                      {m.content && !loading && (
                        <div className="flex items-center gap-4 pt-1 text-[12px] opacity-55">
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
                <div ref={scrollEndRef} />
              </div>
            </div>

            <div
              className={`sticky bottom-0 px-3 py-3 sm:px-6 sm:pb-5 ${
                isInk
                  ? "bg-gradient-to-t from-[#0E1117] via-[#0E1117]/95 to-transparent"
                  : "bg-gradient-to-t from-[#FAF9F6] via-[#FAF9F6]/95 to-transparent"
              }`}
            >
              <div className="mx-auto max-w-[680px]">{composerBox}</div>
            </div>
          </main>
        )}
      </div>

      {/* 只有真正起了盘且用户主动点「看原盘」才弹出的 4×4 交互原盘 */}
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
              className={`flex items-center justify-between gap-2 border-t px-4 py-2.5 text-xs ${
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
