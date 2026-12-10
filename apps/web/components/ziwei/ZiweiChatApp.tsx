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
  extractMentionedPeriods,
  getYearGanzhiLabel,
  loadAstrolabeTheme,
  renderAstrolabePng,
  renderVerdictCardPng,
  saveAstrolabeTheme,
  splitMasterFollowUps,
  type AstrolabeTheme,
  type ExtraHoroscopeEntry,
  type HoroscopeLayer,
  type ParsedBirthHint,
  type PartialBirthState,
} from "@/lib/ziwei";
import { AstrolabeGrid } from "./AstrolabeGrid";
import { HoroscopeBar } from "./HoroscopeBar";
import { MasterMarkdown } from "./MasterMarkdown";
import { MobilePalaceReader } from "./MobilePalaceReader";
import { QuickBirthSheet } from "./QuickBirthSheet";
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
  GlassLayer,
  GlassTabs,
  type GlassOptics,
} from "@/components/liquid-glass";
import { Switch as GlassSwitch } from "@/components/liquid-glass/controls/Switch";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  followUps?: string[];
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

/**
 * 刘伯温「北极星仪」极简双色标志（外周天开环 + 倾角黄道环 + 紫微四芒帝星 + 青玉星枢），
 * 遵循苹果极简克制原则：纯黑白主线 + 青玉星芒，无多余金属渐变或发光滤镜。
 */
function LiuBowenAstrolabeMark({
  size = 32,
  strokeWidth,
  starColor = "#147D83",
  className = "",
}: {
  size?: number;
  strokeWidth?: number;
  starColor?: string;
  className?: string;
}) {
  const sw = strokeWidth ?? (size <= 28 ? 5.8 : size <= 44 ? 4.4 : 3.6);
  const sw2 = Number((sw * 0.85).toFixed(2));
  const dotR = sw >= 5 ? 4.8 : 4.2;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path
        d="M104.8 53.8A42 42 0 1 1 83.7 26.9"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw}
        strokeLinecap="round"
      />
      <ellipse
        cx="64"
        cy="64"
        rx="53"
        ry="20.5"
        transform="rotate(-34 64 64)"
        fill="none"
        stroke="currentColor"
        strokeWidth={sw2}
        strokeOpacity="0.72"
      />
      <path
        d="M64 41C65.6 55.6 70.6 62.4 83.5 64C70.6 65.6 65.6 72.4 64 87C62.4 72.4 57.4 65.6 44.5 64C57.4 62.4 62.4 55.6 64 41Z"
        fill={starColor}
      />
      <circle cx="97.8" cy="38.8" r={dotR} fill={starColor} />
    </svg>
  );
}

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
    // ignore quota errors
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

const STARTER_PROMPTS = [
  {
    tag: "事业",
    toneLight: "text-[#3267A8]",
    toneDark: "text-[#7FB0E8]",
    dotLight: "bg-[#3267A8]",
    dotDark: "bg-[#7FB0E8]",
    text: "1992年3月22日早8点女，今年换工作顺不顺？",
  },
  {
    tag: "感情",
    toneLight: "text-[#9C742E]",
    toneDark: "text-[#DFBF7A]",
    dotLight: "bg-[#9C742E]",
    dotDark: "bg-[#DFBF7A]",
    text: "最近感情很拧巴，不知道该不该继续，帮我看看",
  },
  {
    tag: "抉择",
    toneLight: "text-[#147D83]",
    toneDark: "text-[#56C2C7]",
    dotLight: "bg-[#147D83]",
    dotDark: "bg-[#56C2C7]",
    text: "1989年农历十月十五晚上9点男，适合创业还是打工？",
  },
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
  const [loadingFollowUps, setLoadingFollowUps] = useState(false);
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
  const followUpAbortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const shouldStickBottomRef = useRef<boolean>(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const composerWrapRef = useRef<HTMLDivElement | null>(null);
  const scrollGlassTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 36)}px`;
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

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("theme-dark", isInk);
    root.classList.toggle("dark", isInk);
    root.classList.toggle("theme-light", !isInk);
    root.dataset.theme = isInk ? "dark" : "light";
    const raf = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isInk]);

  useEffect(() => {
    return () => {
      if (scrollGlassTimerRef.current !== null) {
        window.clearTimeout(scrollGlassTimerRef.current);
      }
    };
  }, []);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickBottomRef.current = dist < 110;
    if (scrollGlassTimerRef.current !== null) {
      window.clearTimeout(scrollGlassTimerRef.current);
    }
    scrollGlassTimerRef.current = window.setTimeout(() => {
      const host = composerWrapRef.current?.querySelector("[data-glass-host]");
      host?.dispatchEvent(new Event("glass-measure"));
    }, 90);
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

  const setThemeMode = (next: AstrolabeTheme) => {
    setTheme(next);
    saveAstrolabeTheme(next);
  };

  const logoOrbOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "edge",
      light: 1.25,
      rim: 1.35,
      rimWidth: 1.1,
      bevel: 1.25,
      fresnel: 1.25,
      reflection: 1.4,
      caustic: 1.15,
      refraction: 1.25,
      dispersion: 0.24,
      magnify: 0.1,
      saturation: 1.35,
      cursorLight: true,
      shadow: 1.1,
      shadowSoftness: 1.25,
      shadowOffset: 1.05,
      borderColor: isInk ? "#FFFFFF" : "#000000",
      borderAlpha: isInk ? 0.22 : 0.06,
      borderWidth: 0.8,
      dark: {
        tintColor: "#181A1F",
        tint: 0.56,
        borderColor: "#FFFFFF",
        borderAlpha: 0.22,
      },
    }),
    [isInk],
  );

  const miniLogoOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "edge",
      light: 1.15,
      rim: 1.2,
      bevel: 1.1,
      fresnel: 1.15,
      reflection: 1.25,
      caustic: 1.0,
      refraction: 1.1,
      dispersion: 0.18,
      saturation: 1.3,
      shadow: 0.8,
      borderColor: isInk ? "#FFFFFF" : "#000000",
      borderAlpha: isInk ? 0.18 : 0.06,
      borderWidth: 0.75,
      dark: {
        tintColor: "#181A1F",
        tint: 0.54,
        borderColor: "#FFFFFF",
        borderAlpha: 0.18,
      },
    }),
    [isInk],
  );

  const pillOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "bezel",
      bendDepth: 0.48,
      refraction: 1.25,
      dispersion: 0.18,
      rimShine: 0.78,
      saturation: 1.35,
      borderColor: isInk ? "#FFFFFF" : "#000000",
      borderAlpha: isInk ? 0.16 : 0.07,
      borderWidth: 0.75,
      dark: {
        tintColor: "#181A1F",
        tint: 0.58,
        borderColor: "#FFFFFF",
        borderAlpha: 0.16,
      },
    }),
    [isInk],
  );

  const composerOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "edge",
      light: 1.05,
      rim: 1.15,
      bevel: 1.05,
      fresnel: 1.0,
      reflection: 1.1,
      caustic: 0.9,
      refraction: 1.15,
      dispersion: 0.2,
      saturation: 1.35,
      shadow: 0.95,
      shadowSoftness: 1.2,
      cursorLight: true,
      borderColor: isInk ? "#FFFFFF" : "#000000",
      borderAlpha: isInk ? 0.16 : 0.07,
      borderWidth: 0.8,
      dark: {
        tintColor: "#191B20",
        tint: 0.62,
        borderColor: "#FFFFFF",
        borderAlpha: 0.16,
      },
    }),
    [isInk],
  );

  const starterCardOptics = useMemo<GlassOptics>(
    () => ({
      bendMode: "bezel",
      bendDepth: 0.3,
      refraction: 1.15,
      dispersion: 0.16,
      rimShine: 0.74,
      saturation: 1.35,
      borderColor: isInk ? "#FFFFFF" : "#000000",
      borderAlpha: isInk ? 0.14 : 0.07,
      borderWidth: 0.75,
      dark: {
        tintColor: "#16181D",
        tint: 0.64,
        borderColor: "#FFFFFF",
        borderAlpha: 0.14,
      },
    }),
    [isInk],
  );

  const userBubbleOptics = useMemo<GlassOptics>(
    () => ({
      light: 1.1,
      rim: 1.15,
      fresnel: 1.1,
      reflection: 1.15,
      shadow: 0.65,
    }),
    [],
  );

  const handleNewChat = () => {
    abortRef.current?.abort();
    followUpAbortRef.current?.abort();
    setLoading(false);
    setLoadingFollowUps(false);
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
    followUpAbortRef.current?.abort();
    setLoading(false);
    setLoadingFollowUps(false);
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

    // 确定性识别用户本轮提到的任意未来/过去年份或月份（如 2027年 / 明年开春 / 未来三年），<2ms 算好叠盘
    let extraHoroscopes: ExtraHoroscopeEntry[] | undefined;
    if (chartForPrompt && nextBirth) {
      const periods = extractMentionedPeriods(q, targetDate);
      if (periods.length > 0) {
        const profInput = {
          ...birthHintToInput(nextBirth),
          schoolConfig: DEFAULT_SCHOOL_CONFIG,
        };
        extraHoroscopes = periods
          .map((p) => {
            try {
              return {
                label: p.label,
                includeMonth: p.includeMonth,
                horoscope: computeFullHoroscope(profInput, p.isoDate, 12),
              };
            } catch {
              return null;
            }
          })
          .filter((x): x is ExtraHoroscopeEntry => x !== null);
      }
    }

    const partialNote = !chartForPrompt ? describePartialBirth(extracted.partial) : "";
    const systemContext = buildMasterSystemContext(
      chartForPrompt,
      horoForPrompt,
      partialNote,
      partnerContext || undefined,
      extraHoroscopes,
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
      statusText: chartForPrompt ? "刘伯温正在观盘思量…" : "刘伯温正在听你说…",
    };

    shouldStickBottomRef.current = true;
    followUpAbortRef.current?.abort();
    setLoadingFollowUps(false);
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
        throw new Error(`暂时连不上刘伯温（HTTP ${res.status}）`);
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
            const { body } = splitMasterFollowUps(accText);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: body, statusText: undefined } : m,
              ),
            );
          } else if (ev.type === "text_replace") {
            accText = ev.text ?? "";
            const { body } = splitMasterFollowUps(accText);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: body, statusText: undefined } : m,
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

      const parsedFinal = splitMasterFollowUps(accText);
      const finalMessages = nextMessages.map((m) =>
        m.id === assistantId
          ? {
              ...m,
              content: parsedFinal.body,
              followUps: parsedFinal.followUps.length > 0 ? parsedFinal.followUps : undefined,
              error: errText || undefined,
              statusText: undefined,
            }
          : m,
      );
      setMessages(finalMessages);
      if (parsedFinal.body.trim()) {
        saveCurrentChat(finalMessages, chatId, nextBirth, nextPartner);

        // 回答结束后立即调用独立轻量 /api/followups，基于本轮真实问题与刚说出的回答精准联想 3 条追问
        if (!errText && parsedFinal.followUps.length === 0) {
          const fuAc = new AbortController();
          followUpAbortRef.current = fuAc;
          setLoadingFollowUps(true);
          void fetch("/api/followups", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: fuAc.signal,
            body: JSON.stringify({
              question: q,
              answer: parsedFinal.body,
              hasChart: Boolean(chartForPrompt),
            }),
          })
            .then((r) => (r.ok ? r.json() : { followUps: [] }))
            .then((data: { followUps?: string[] }) => {
              const items = Array.isArray(data.followUps) ? data.followUps.slice(0, 3) : [];
              if (items.length === 0 || fuAc.signal.aborted) return;
              const enriched = finalMessages.map((m) =>
                m.id === assistantId ? { ...m, followUps: items } : m,
              );
              setMessages(enriched);
              saveCurrentChat(enriched, chatId, nextBirth, nextPartner);
            })
            .catch(() => {
              // ignore abort or network hiccup
            })
            .finally(() => {
              if (followUpAbortRef.current === fuAc) {
                followUpAbortRef.current = null;
                setLoadingFollowUps(false);
              }
            });
        }
      }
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
      a.download = `刘伯温签文-${targetDate}.png`;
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
      a.download = `刘伯温原盘-${activeChartBundle.chart.solarDate}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setExportingChart(false);
    }
  };

  // 延续建联原生建筑感侧栏（240px，冰雾底色 + 折面标志 + 新对话 + 往期对话）
  const sidebarBody = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex items-center gap-2.5 text-left cursor-pointer group"
        >
          <div
            data-glass-host=""
            className="relative flex h-9 w-9 items-center justify-center rounded-[11px] border border-black/[0.06] bg-white/80 shadow-xs backdrop-blur-md dark:border-white/15 dark:bg-[#181A1F]/80"
          >
            <GlassLayer
              material="clear"
              tint={isInk ? 0.52 : 0.68}
              blur={1}
              swell={false}
              optics={miniLogoOptics}
            />
            <LiuBowenAstrolabeMark
              size={24}
              strokeWidth={4.2}
              starColor={isInk ? "#56C2C7" : "#147D83"}
              className={`relative z-10 ${isInk ? "text-[#F5F5F7]" : "text-[#1D1D1F]"}`}
            />
          </div>
          <div>
            <div className="font-display text-[17px] font-semibold leading-none tracking-tight">
              刘伯温
            </div>
            <div className="mt-1 text-[10.5px] opacity-55">{yearGanzhi} · 紫微观盘</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="关闭菜单"
          className="lg:hidden rounded-lg p-1.5 opacity-60 hover:opacity-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <GlassButton
        material="clear"
        size="md"
        pull={false}
        tint={isInk ? 0.54 : 0.72}
        onClick={handleNewChat}
        className="mt-6 h-10 w-full !justify-between rounded-full px-4 text-[13px] font-medium"
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="w-4 h-4 text-[#147D83] dark:text-[#56C2C7]" />
          新对话
        </span>
        <ArrowUpRight className="w-3.5 h-3.5 opacity-45" />
      </GlassButton>

      <div className="mt-7 flex-1 overflow-y-auto space-y-1">
        <div className="px-2 pb-2 text-[11px] tracking-wider uppercase opacity-45">往期对话</div>
        {savedChats.length > 0 ? (
          savedChats.map((c) => (
            <div
              key={c.id}
              onClick={() => handleOpenChat(c)}
              className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] cursor-pointer transition ${
                c.id === chatId
                  ? isInk
                    ? "bg-[#18242E] text-[#E8F3F5] font-medium border border-[#56C2C7]/25"
                    : "bg-white text-[#147D83] font-medium shadow-2xs border border-[#DCE5EE]"
                  : "opacity-80 hover:bg-white/60 dark:hover:bg-white/[0.05] border border-transparent"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate">{c.title}</div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] opacity-50">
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

      {rememberedBirth && (
        <GlassCard
          blur={3}
          tint={isInk ? 0.62 : 0.78}
          optics={starterCardOptics}
          className="mt-3 rounded-[20px] px-3.5 py-2.5 text-[11.5px] space-y-1"
        >
          <div className="flex items-center justify-between">
            <span className="opacity-60">已记住生辰</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setBirthSheetOpen(true);
                }}
                className={`cursor-pointer font-medium ${isInk ? "text-[#56C2C7]" : "text-[#147D83]"}`}
              >
                修改
              </button>
              <button
                type="button"
                onClick={handleClearRememberedBirth}
                className="opacity-55 hover:opacity-100 cursor-pointer"
              >
                清除
              </button>
            </div>
          </div>
          <div className="font-mono text-[11px] opacity-85 truncate">
            {rememberedBirth.calendar === "lunar" ? "农历 " : ""}
            {rememberedBirth.date} {String(rememberedBirth.hour).padStart(2, "0")}:
            {String(rememberedBirth.minute).padStart(2, "0")} · {rememberedBirth.gender}
            {rememberedBirth.cityName ? ` · ${rememberedBirth.cityName}` : ""}
          </div>
        </GlassCard>
      )}

      <div
        className={`mt-3 flex items-center justify-between border-t pt-3 px-1.5 text-[11px] ${
          isInk ? "border-white/[0.08] text-slate-400" : "border-[#DCE4EE] text-[#6E7E90]"
        }`}
      >
        <span>离线排盘 · 本机推理</span>
        <div className="inline-flex items-center gap-1.5" aria-label="切换昼夜模式">
          <Sun className={`w-3.5 h-3.5 transition-opacity ${isInk ? "opacity-35" : "text-[#147D83] opacity-90"}`} />
          <GlassSwitch
            size="sm"
            checked={isInk}
            onChange={(checked) => setThemeMode(checked ? "ink" : "xuan")}
            label=""
            color="#147D83"
            theme={isInk ? "dark" : "light"}
          />
          <Moon className={`w-3.5 h-3.5 transition-opacity ${isInk ? "text-[#56C2C7] opacity-95" : "opacity-35"}`} />
        </div>
      </div>
    </div>
  );

  // 苹果风 48px 液滴捏出输入框：空态为极简一体玻璃胶囊；打字或生成中从右侧液态「捏」出 48×48 圆形发送/停止液滴
  const hasDroplet = Boolean(input.trim()) || loading;
  const composerBox = (
    <div ref={composerWrapRef} className="w-full">
      <form
        data-glass-host=""
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
        className={`relative flex h-12 w-full items-center rounded-[24px] border shadow-sm backdrop-blur-md ${
          isInk
            ? "border-white/15 bg-[#191B20]/75 text-[#F5F5F7]"
            : "border-black/[0.08] bg-white/80 text-[#1D1D1F]"
        }`}
      >
        <GlassLayer
          material="clear"
          tint={isInk ? 0.6 : 0.74}
          blur={3.5}
          swell={false}
          droplet={hasDroplet ? "apart" : "merged"}
          restHeight={48}
          optics={composerOptics}
        />

        <div
          className="relative z-10 flex h-full w-full items-center pl-4 transition-[padding] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
          style={{ paddingRight: hasDroplet ? 72 : 16 }}
        >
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
            className={`max-h-[36px] min-h-[24px] flex-1 resize-none overflow-y-auto bg-transparent py-1 text-[15px] leading-[1.45] outline-none ${
              isInk
                ? "text-[#F5F5F7] placeholder:text-[#8E8E93]"
                : "text-[#1D1D1F] placeholder:text-[#8E8E93]"
            }`}
          />
        </div>

        {/* 右侧 48×48 液滴操作键：由 WebGL2 GlassLayer 原生捏出与融回 */}
        <button
          data-glass-drop=""
          type={loading ? "button" : "submit"}
          onClick={loading ? stopReading : undefined}
          disabled={!hasDroplet}
          aria-hidden={!hasDroplet || undefined}
          tabIndex={hasDroplet ? 0 : -1}
          aria-label={loading ? "停一下" : "发送"}
          className={`absolute top-0 right-0 z-10 flex h-12 w-12 items-center justify-center rounded-full cursor-pointer outline-none transition-all duration-250 ease-[cubic-bezier(.2,.8,.2,1)] ${
            hasDroplet
              ? "opacity-100 scale-100 pointer-events-auto"
              : "opacity-0 scale-75 pointer-events-none"
          }`}
        >
          <span
            className={`flex h-8 w-8 items-center justify-center rounded-full transition-transform active:scale-90 ${
              loading
                ? "bg-[#D93848] text-white"
                : isInk
                  ? "bg-[#56C2C7] text-[#0A0B0D]"
                  : "bg-[#147D83] text-white"
            }`}
          >
            {loading ? (
              <Square className="w-3 h-3 fill-current" />
            ) : (
              <ArrowUp className="w-4 h-4 stroke-[2.4]" />
            )}
          </span>
        </button>
      </form>
    </div>
  );

  const lastTurn = messages[messages.length - 1];
  const canShowFollowUpArea =
    !loading && lastTurn?.role === "assistant" && Boolean(lastTurn.content) && !lastTurn.error;
  const followUpSuggestions = canShowFollowUpArea ? (lastTurn.followUps ?? []) : [];

  return (
    <div
      className={`${isInk ? "theme-dark dark" : "theme-light"} ${isEmpty ? "min-h-dvh" : "h-dvh overflow-hidden"} w-full overflow-x-hidden flex ${
        isInk ? "bg-[#0A0B0D] text-[#F5F5F7]" : "bg-[#F2F2F7] text-[#1D1D1F]"
      }`}
    >
      {/* 桌面常驻轻侧栏（纯净苹果抬升面，零杂色边框） */}
      <aside
        data-glass-skip=""
        className={`hidden lg:flex w-[240px] shrink-0 flex-col border-r px-4 py-6 sticky top-0 h-dvh z-10 ${
          isInk ? "border-white/[0.08] bg-[#15171A]" : "border-black/[0.07] bg-white"
        }`}
      >
        {sidebarBody}
      </aside>

      {/* 手机侧栏抽屉 */}
      {mobileMenuOpen && (
        <div
          data-glass-skip=""
          className="fixed inset-0 z-50 flex lg:hidden bg-black/35 backdrop-blur-[3px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            data-glass-skip=""
            className={`h-full w-[276px] max-w-[82vw] border-r px-4 py-5 shadow-2xl ${
              isInk ? "border-white/[0.08] bg-[#15171A]" : "border-black/[0.07] bg-white"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarBody}
          </div>
        </div>
      )}

      {/* 右侧主对话舞台（纯苹果灰白 / 纯玄黑素底，彻底砍掉装饰星轨与霓虹光晕） */}
      <div
        key={`stage-${theme}`}
        className={`flex flex-1 flex-col min-w-0 relative ${isEmpty ? "min-h-dvh" : "h-dvh overflow-hidden"}`}
        style={{
          background: isInk
            ? "linear-gradient(180deg, #111317 0%, #0A0B0D 52%, #07080A 100%)"
            : "linear-gradient(180deg, #FFFFFF 0%, #F2F2F7 48%, #EBEBF0 100%)",
        }}
      >
        {/* 手机液态玻璃浮顶栏（40px 档位：左侧菜单 + 居中品牌胶囊，零多余装饰） */}
        <header className="lg:hidden sticky top-0 z-20 flex h-[60px] items-center justify-between px-3.5 pt-1.5">
          <GlassButton
            material="clear"
            size="md"
            pull={false}
            tint={isInk ? 0.54 : 0.72}
            onClick={() => setMobileMenuOpen(true)}
            aria-label="打开菜单"
            icon={<Menu className="w-4 h-4" />}
            className="!h-10 !w-10 !p-0"
          />

          <GlassButton
            material="clear"
            size="md"
            pull={false}
            tint={isInk ? 0.54 : 0.74}
            onClick={handleNewChat}
            className="!h-10 px-4"
          >
            <span className="inline-flex items-center gap-2">
              <LiuBowenAstrolabeMark
                size={19}
                starColor={isInk ? "#56C2C7" : "#147D83"}
                className={isInk ? "text-[#F5F5F7]" : "text-[#1D1D1F]"}
              />
              <span className="font-display text-[14.5px] font-semibold tracking-tight">刘伯温</span>
            </span>
          </GlassButton>

          <span aria-hidden="true" className="h-10 w-10 shrink-0" />
        </header>

        {/* 桌面右上角液态玻璃昼夜拨钮胶囊 */}
        <div className="hidden lg:flex fixed top-4 right-5 z-20">
          <GlassCard
            blur={3}
            tint={isInk ? 0.58 : 0.76}
            optics={pillOptics}
            className="flex h-10 items-center gap-2 rounded-full px-3"
          >
            <Sun
              className={`w-3.5 h-3.5 transition-opacity ${
                isInk ? "opacity-40" : "text-[#147D83] opacity-95"
              }`}
            />
            <GlassSwitch
              size="sm"
              checked={isInk}
              onChange={(checked) => setThemeMode(checked ? "ink" : "xuan")}
              label=""
              color="#147D83"
              theme={isInk ? "dark" : "light"}
            />
            <Moon
              className={`w-3.5 h-3.5 transition-opacity ${
                isInk ? "text-[#56C2C7] opacity-95" : "opacity-40"
              }`}
            />
          </GlassCard>
        </div>

        {isEmpty ? (
          /* 欢迎页：极净苹果白灰留白 + 纯粹厚晶玻璃北极星仪 + 静止玻璃胶囊 + 48px 液滴捏出输入框 + 3 张极简开场卡 */
          <main className="relative z-10 mx-auto flex w-full max-w-[720px] flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
            <div className="relative mb-5 flex items-center justify-center">
              <div
                data-glass-host=""
                className="relative flex h-[80px] w-[80px] sm:h-[88px] sm:w-[88px] items-center justify-center rounded-[24px] sm:rounded-[26px] border border-black/[0.06] bg-white/80 shadow-md backdrop-blur-md dark:border-white/18 dark:bg-[#181A1F]/80 select-none"
              >
                <GlassLayer
                  material="clear"
                  tint={isInk ? 0.54 : 0.72}
                  blur={1.2}
                  swell={true}
                  pull={true}
                  optics={logoOrbOptics}
                />
                <LiuBowenAstrolabeMark
                  size={60}
                  strokeWidth={3.8}
                  starColor={isInk ? "#56C2C7" : "#147D83"}
                  className={`relative z-10 w-[54px] h-[54px] sm:w-[60px] sm:h-[60px] ${
                    isInk ? "text-[#F5F5F7]" : "text-[#1D1D1F]"
                  }`}
                />
              </div>
            </div>

            <div className="mb-3">
              <GlassCard
                blur={2.5}
                tint={isInk ? 0.58 : 0.76}
                optics={pillOptics}
                className="inline-flex h-8 items-center gap-2 rounded-full px-3.5 text-[11.5px] font-medium tracking-wide"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isInk ? "bg-[#56C2C7]" : "bg-[#147D83]"
                  }`}
                />
                <span className={isInk ? "text-[#E5E5EA]" : "text-[#1D1D1F]"}>
                  刘伯温 · {yearGanzhi}
                </span>
              </GlassCard>
            </div>

            <h1 className="font-display text-[28px] sm:text-[36px] font-semibold tracking-tight text-center leading-tight">
              坐下聊，想问什么？
            </h1>
            <p
              className={`mt-2.5 mb-7 text-center text-[13.5px] sm:text-[14.5px] max-w-[440px] leading-relaxed ${
                isInk ? "text-[#98989D]" : "text-[#6E6E73]"
              }`}
            >
              报上你的出生年月日时和性别，或者直接说说眼下拿不准的事。
            </p>

            {birthHint && (
              <div className="mb-3.5">
                <GlassCard
                  blur={2.5}
                  tint={isInk ? 0.58 : 0.76}
                  optics={pillOptics}
                  className="inline-flex h-8 items-center gap-2 rounded-full px-3.5 text-[11.5px]"
                >
                  <span className={isInk ? "text-[#E5E5EA]" : "text-[#1D1D1F]"}>
                    沿用生辰 · {birthHint.calendar === "lunar" ? "农历" : ""}
                    {birthHint.date} {String(birthHint.hour).padStart(2, "0")}:
                    {String(birthHint.minute).padStart(2, "0")} {birthHint.gender}命
                  </span>
                  <button
                    type="button"
                    onClick={() => setBirthHint(null)}
                    title="为其他人算"
                    aria-label="本次不沿用生辰"
                    className="opacity-60 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </GlassCard>
              </div>
            )}

            <div className="w-full max-w-[660px]">{composerBox}</div>

            {/* 三张极简液态玻璃分类引导卡（统一 20px 同心圆角） */}
            <div className="mt-7 w-full max-w-[660px] space-y-3">
              <div
                className={`flex items-center gap-3 text-[11px] tracking-wider ${
                  isInk ? "text-[#8E8E93]" : "text-[#6E6E73]"
                }`}
              >
                <span>从一个问题开始</span>
                <span className="h-px flex-1 bg-current opacity-15" />
              </div>

              <div className="flex flex-col sm:grid sm:grid-cols-3 gap-3">
                {STARTER_PROMPTS.map((item) => (
                  <GlassCard
                    key={item.text}
                    blur={3}
                    tint={isInk ? 0.62 : 0.8}
                    optics={starterCardOptics}
                    className="rounded-[20px] transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.985]"
                  >
                    <button
                      type="button"
                      onClick={() => void sendQuestion(item.text)}
                      className="group flex h-full w-full flex-col justify-between gap-2 px-4 py-3.5 text-left cursor-pointer"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11.5px] font-medium ${
                            isInk ? item.toneDark : item.toneLight
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isInk ? item.dotDark : item.dotLight
                            }`}
                          />
                          {item.tag}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-35 group-hover:opacity-90 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                      </div>
                      <span
                        className={`text-[13px] leading-[1.55] ${
                          isInk ? "text-slate-200" : "text-[#253443]"
                        }`}
                      >
                        {item.text}
                      </span>
                    </button>
                  </GlassCard>
                ))}
              </div>
            </div>
          </main>
        ) : (
          /* 纯净对话流（正文保持素底高对比阅读，底部液态玻璃浮窗可透过文字折射） */
          <main className="relative z-10 flex flex-1 flex-col min-h-0">
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 pt-3 pb-32 sm:px-6 sm:pt-8 sm:pb-36"
            >
              <div className="mx-auto max-w-[680px] space-y-6">
                {messages.map((m, idx) => {
                  if (m.role === "user") {
                    return (
                      <div key={m.id} className={`flex justify-end ${idx > 0 ? "pt-2" : ""}`}>
                        <GlassCard
                          material="tinted"
                          optics={userBubbleOptics}
                          className={`max-w-[84%] rounded-[22px] rounded-br-[8px] px-4 py-2.5 text-[15px] leading-[1.65] text-white ${
                            isInk ? "bg-[#17787E]" : "bg-[#147D83]"
                          }`}
                        >
                          {m.content}
                        </GlassCard>
                      </div>
                    );
                  }

                  const prevUserText = messages[idx - 1]?.content ?? "";
                  return (
                    <article
                      key={m.id}
                      className={`space-y-3 pb-5 border-b last:border-b-0 ${
                        isInk ? "border-white/[0.06]" : "border-[#E4ECF3]"
                      }`}
                    >
                      {/* 致敬原建联的 .answer-byline 建筑感细线抬头 */}
                      <div className="flex items-center gap-2.5">
                        <div className="inline-flex items-center gap-1.5 shrink-0">
                          <LiuBowenAstrolabeMark
                            size={20}
                            starColor={isInk ? "#56C2C7" : "#147D83"}
                            className={isInk ? "text-[#E6F3F3]" : "text-[#182422]"}
                          />
                          <span
                            className={`font-display text-[13.5px] font-semibold ${
                              isInk ? "text-[#6AD1D6]" : "text-[#147D83]"
                            }`}
                          >
                            刘伯温
                          </span>
                        </div>
                        <span
                          className={`h-px flex-1 ${
                            isInk ? "bg-white/[0.08]" : "bg-[#E2EAF2]"
                          }`}
                        />
                        {m.castSummary && activeChartBundle && (
                          <GlassButton
                            material="clear"
                            size="sm"
                            pull={false}
                            tint={isInk ? 0.38 : 0.56}
                            onClick={() => setChartModalOpen(true)}
                            icon={<ArrowUpRight className="w-3 h-3" />}
                            className={`!h-7 px-2.5 !text-[11.5px] font-medium shrink-0 ${
                              isInk ? "!text-[#7ADCE0]" : "!text-[#0F6E74]"
                            }`}
                          >
                            看原盘
                          </GlassButton>
                        )}
                      </div>

                      {m.castSummary && activeChartBundle && (
                        <div
                          className={`text-[12px] leading-snug ${
                            isInk ? "text-slate-400" : "text-[#6E7F91]"
                          }`}
                        >
                          已起盘 · {m.castSummary}
                        </div>
                      )}

                      {m.synastryNote && (
                        <GlassCard
                          blur={2.5}
                          tint={isInk ? 0.4 : 0.56}
                          optics={pillOptics}
                          className="inline-flex items-center rounded-full px-3 py-1 text-[11.5px]"
                        >
                          <span className={isInk ? "text-[#7AD6DA]" : "text-[#0F696E]"}>
                            {m.synastryNote}
                          </span>
                        </GlassCard>
                      )}

                      {m.statusText && !m.content && (
                        <div className="flex items-center gap-2 py-1.5 text-[13.5px] opacity-60">
                          <span className="inline-flex gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#147D83] dark:bg-[#56C2C7] animate-bounce [animation-delay:-0.25s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-[#147D83] dark:bg-[#56C2C7] animate-bounce [animation-delay:-0.12s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-[#147D83] dark:bg-[#56C2C7] animate-bounce" />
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
                        <div className="pt-2">
                          <GlassButtonGroup
                            aria-label="回复操作"
                            size="sm"
                            material="clear"
                            tint={isInk ? 0.4 : 0.54}
                          >
                            <GlassButtonGroupItem
                              onClick={() => void copyAnswer(m.id, m.content)}
                            >
                              {copiedId === m.id ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedId === m.id ? "已复制" : "复制"}</span>
                            </GlassButtonGroupItem>
                            {activeChartBundle && <GlassButtonGroupSeparator />}
                            {activeChartBundle && (
                              <GlassButtonGroupItem
                                disabled={savingCardId === m.id}
                                onClick={() => void handleSaveVerdictCard(m, prevUserText)}
                              >
                                <ImageIcon className="w-3.5 h-3.5" />
                                <span>{savingCardId === m.id ? "生成中…" : "存签文"}</span>
                              </GlassButtonGroupItem>
                            )}
                            {activeChartBundle && <GlassButtonGroupSeparator />}
                            {activeChartBundle && (
                              <GlassButtonGroupItem onClick={() => setChartModalOpen(true)}>
                                <LayoutGrid className="w-3.5 h-3.5" />
                                <span>看原盘</span>
                              </GlassButtonGroupItem>
                            )}
                          </GlassButtonGroup>
                        </div>
                      )}
                    </article>
                  );
                })}

                {canShowFollowUpArea && (followUpSuggestions.length > 0 || loadingFollowUps || !activeChartBundle) && (
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {!activeChartBundle && (
                      <GlassButton
                        material="tinted"
                        size="sm"
                        pull={false}
                        icon={<Calendar className="w-3.5 h-3.5" />}
                        iconPosition="start"
                        onClick={() => setBirthSheetOpen(true)}
                        className={
                          isInk
                            ? "bg-[#56C2C7] text-[#0B141A]"
                            : "bg-[#147D83] text-white"
                        }
                      >
                        点此快速报生辰
                      </GlassButton>
                    )}
                    {loadingFollowUps && followUpSuggestions.length === 0 ? (
                      <>
                        <span
                          className={`h-8 w-36 rounded-full animate-pulse ${
                            isInk ? "bg-white/[0.06]" : "bg-[#E7EEF5]"
                          }`}
                        />
                        <span
                          className={`h-8 w-44 rounded-full animate-pulse ${
                            isInk ? "bg-white/[0.06]" : "bg-[#E7EEF5]"
                          }`}
                        />
                      </>
                    ) : (
                      followUpSuggestions.map((s) => (
                        <GlassButton
                          key={s}
                          material="clear"
                          size="md"
                          pull={false}
                          tint={isInk ? 0.56 : 0.74}
                          onClick={() => void sendQuestion(s)}
                          className="max-w-full !h-auto min-h-10 py-2 px-4 !rounded-[20px] !whitespace-normal text-left font-medium leading-snug text-[13px]"
                        >
                          <span className="break-words">{s}</span>
                        </GlassButton>
                      ))
                    )}
                  </div>
                )}

                <div ref={scrollEndRef} />
              </div>
            </div>

            <div
              className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3 pt-5 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 ${
                isInk
                  ? "bg-gradient-to-t from-[#0A0B0D]/90 via-[#0A0B0D]/40 to-transparent"
                  : "bg-gradient-to-t from-[#EBEBF0]/90 via-[#F2F2F7]/40 to-transparent"
              }`}
            >
              <div className="pointer-events-auto mx-auto max-w-[680px]">{composerBox}</div>
            </div>
          </main>
        )}
      </div>

      {/* 按需呼出的极简「报生辰」底抽屉 */}
      <QuickBirthSheet
        key={birthSheetOpen ? `qb-${birthHint?.date ?? "new"}` : "qb-closed"}
        open={birthSheetOpen}
        isInk={isInk}
        initial={birthHint}
        onClose={() => setBirthSheetOpen(false)}
        onSubmit={handleQuickBirthSubmit}
      />

      {/* 按需呼出的 4×4 交互原盘液态玻璃弹层 */}
      {chartModalOpen && activeChartBundle && focusPalace && (
        <div
          data-glass-skip=""
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B141B]/50 backdrop-blur-[4px] sm:p-4"
          onClick={() => setChartModalOpen(false)}
        >
          <GlassCard
            blur={10}
            tint={isInk ? 0.84 : 0.9}
            className={`flex max-h-[94dvh] w-full max-w-[960px] flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] ${
              isInk ? "text-slate-100" : "text-[#16202C]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`flex items-center justify-between gap-2 border-b px-3 sm:px-4 py-2.5 text-xs ${
                isInk ? "border-white/10" : "border-black/[0.08]"
              }`}
            >
              <div className="flex items-center gap-2">
                <LiuBowenAstrolabeMark
                  size={20}
                  starColor={isInk ? "#56C2C7" : "#147D83"}
                  className={isInk ? "text-[#E6F3F3]" : "text-[#182422]"}
                />
                <span className="font-display font-semibold text-[13px]">原盘星象</span>
                <GlassButton
                  material="clear"
                  size="sm"
                  pull={false}
                  disabled={exportingChart}
                  onClick={() => void handleExportChartPng()}
                  icon={<Download className="w-3 h-3" />}
                  iconPosition="start"
                  className="!h-7 !px-2.5 !text-[11px]"
                >
                  {exportingChart ? "存图中…" : "存盘图"}
                </GlassButton>
                <div className="sm:hidden">
                  <GlassTabs
                    aria-label="手机原盘视图"
                    size="sm"
                    value={mobileFocus ? "single" : "grid"}
                    onValueChange={(v) => setMobileFocus(v === "single")}
                    options={[
                      { value: "grid", label: "全盘", icon: <LayoutGrid className="w-3 h-3" /> },
                      { value: "single", label: "单宫", icon: <SquareMenu className="w-3 h-3" /> },
                    ]}
                    highlightClassName={isInk ? "bg-[#1C333B]" : "bg-white shadow-xs"}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChartModalOpen(false)}
                aria-label="关闭原盘"
                className="rounded-full p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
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
                isInk ? "border-white/10" : "border-black/[0.08]"
              }`}
            >
              <span className="font-display truncate">
                已点：<strong>{focusPalace.name}</strong>[{focusPalace.heavenlyStem}
                {focusPalace.earthlyBranch}]
              </span>
              <GlassButton
                material="tinted"
                size="sm"
                pull={false}
                onClick={() => {
                  setChartModalOpen(false);
                  void sendQuestion(
                    `刘伯温，顺便帮我细看一下我的「${focusPalace.name}」，今年这里有什么讲究？`,
                  );
                }}
                className={
                  isInk
                    ? "bg-[#56C2C7] text-[#0B141A] font-display"
                    : "bg-[#147D83] text-white font-display"
                }
              >
                问刘伯温这一宫
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
