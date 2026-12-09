"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  ArrowUpRight,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Compass,
  Copy,
  Download,
  FileClock,
  GitBranch,
  Heart,
  LayoutGrid,
  Menu,
  Moon,
  Plus,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  SquareMenu,
  Sun,
  Trash2,
  TrendingUp,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  DEFAULT_SCHOOL_CONFIG,
  SAMPLE_PROFILE,
  SCHOOLS,
  birthHintToInput,
  buildZiweiFocusQuestion,
  buildZiweiSystemContext,
  computeFullHoroscope,
  computeFullZiwei,
  detectClassicPatterns,
  loadAstrolabeTheme,
  loadProfiles,
  loadSchoolConfig,
  loadVerificationNotes,
  parseBirthFromText,
  renderAstrolabePng,
  saveAstrolabeTheme,
  saveProfiles,
  saveSchoolConfig,
  saveVerificationNotes,
  type AiReadingStyle,
  type AstrolabeTheme,
  type HoroscopeLayer,
  type SavedZiweiProfile,
  type SchoolConfig,
  type ZiweiVerificationNote,
} from "@/lib/ziwei";
import { AstrolabeGrid } from "./AstrolabeGrid";
import { HoroscopeBar } from "./HoroscopeBar";
import { MobilePalaceReader } from "./MobilePalaceReader";
import { ProfileDrawer } from "./ProfileDrawer";
import { RectificationModal } from "./RectificationModal";
import { SynastryModal } from "./SynastryModal";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  rawQuestion?: string;
  palaceIndex?: number;
  palaceName?: string;
  chartSummary?: string;
  autoChartNote?: string;
  statusText?: string;
  error?: string;
  savedNote?: boolean;
};

type SavedChat = {
  id: string;
  title: string;
  profileId: string;
  updatedAt: string;
  messages: ChatTurn[];
};

const CHATS_STORAGE_KEY = "jl_ziwei_chats_v1";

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
    window.localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(chats.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

function currentIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function defaultDueDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const STARTER_CARDS = [
  {
    category: "事业与财运",
    icon: TrendingUp,
    palaceName: "官禄",
    question: "结合我的官禄宫与财帛宫，今年最该抓住什么机会、避开什么坑？",
  },
  {
    category: "感情与关系",
    icon: Heart,
    palaceName: "夫妻",
    question: "拆解我的夫妻宫与飞星四化，我适合什么样的伴侣、今年感情有什么节点？",
  },
  {
    category: "格局与底色",
    icon: Sparkles,
    palaceName: "命宫",
    question: "用大白话讲透我的核心天赋、最容易内耗的盲区，以及未来三年的节奏。",
  },
];

export function ZiweiChatApp() {
  const [profiles, setProfiles] = useState<SavedZiweiProfile[]>([SAMPLE_PROFILE]);
  const [activeId, setActiveId] = useState<string>(SAMPLE_PROFILE.id);
  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>(DEFAULT_SCHOOL_CONFIG);
  const [theme, setTheme] = useState<AstrolabeTheme>("xuan");
  const [notes, setNotes] = useState<ZiweiVerificationNote[]>([]);
  const [savedChats, setSavedChats] = useState<SavedChat[]>([]);

  const [chatId, setChatId] = useState<string>(() => `c-${Date.now().toString(36)}`);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [style, setStyle] = useState<AiReadingStyle>("plain");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 命盘与运限控制（按需呼出 4×4 命盘，绝不霸占首页）
  const [activeLayer, setActiveLayer] = useState<HoroscopeLayer>("yearly");
  const [targetDate, setTargetDate] = useState<string>("2026-12-09");
  const [targetHour, setTargetHour] = useState<number>(12);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [showFlyingLines, setShowFlyingLines] = useState<boolean>(true);
  const [showAdjectiveStars, setShowAdjectiveStars] = useState<boolean>(true);
  const [mobileFocus, setMobileFocus] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  // 抽屉与弹窗状态
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [verifyDrawerOpen, setVerifyDrawerOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"profiles" | "editor" | "school">("profiles");
  const [rectifyOpen, setRectifyOpen] = useState(false);
  const [synastryOpen, setSynastryOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const saved = loadProfiles();
      setProfiles(saved);
      setActiveId(saved[0]?.id ?? SAMPLE_PROFILE.id);
      setSchoolConfig(loadSchoolConfig());
      setTheme(loadAstrolabeTheme());
      setNotes(loadVerificationNotes());
      setSavedChats(loadSavedChats());
      setTargetDate(currentIsoDate());
      setTargetHour(new Date().getHours());
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeId) ?? profiles[0] ?? SAMPLE_PROFILE,
    [profiles, activeId],
  );

  const chartState = useMemo(() => {
    try {
      const merged = { ...activeProfile, schoolConfig };
      const chart = computeFullZiwei(merged);
      const horoscope = computeFullHoroscope(merged, targetDate, targetHour);
      return { chart, horoscope, error: "" };
    } catch (err) {
      return {
        chart: computeFullZiwei({ ...SAMPLE_PROFILE, schoolConfig }),
        horoscope: computeFullHoroscope({ ...SAMPLE_PROFILE, schoolConfig }, targetDate, targetHour),
        error: err instanceof Error ? err.message : "排盘参数有误，请检查生辰设置。",
      };
    }
  }, [activeProfile, schoolConfig, targetDate, targetHour]);

  const patterns = useMemo(() => detectClassicPatterns(chartState.chart), [chartState.chart]);
  const effectiveSelectedIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < 12
      ? selectedIndex
      : chartState.chart.mingPalaceIndex;
  const focusPalace =
    chartState.chart.palaces[effectiveSelectedIndex] ??
    chartState.chart.palaces[chartState.chart.mingPalaceIndex];
  const schoolMeta = SCHOOLS[schoolConfig.school] ?? SCHOOLS.default;
  const isInk = theme === "ink";
  const isEmpty = messages.length === 0;

  // 自动滚动到最新回答
  useEffect(() => {
    if (messages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, loading]);

  const saveCurrentChat = (nextMessages: ChatTurn[], targetChatId: string, profileId: string) => {
    const firstUser = nextMessages.find((m) => m.role === "user");
    if (!firstUser) return;
    const title = (firstUser.rawQuestion || firstUser.content).trim().slice(0, 26);
    const updated: SavedChat = {
      id: targetChatId,
      title,
      profileId,
      updatedAt: new Date().toISOString(),
      messages: nextMessages,
    };
    setSavedChats((prev) => {
      const next = [updated, ...prev.filter((c) => c.id !== targetChatId)].slice(0, 30);
      persistSavedChats(next);
      return next;
    });
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setChatId(`c-${Date.now().toString(36)}`);
    setMessages([]);
    setInput("");
    setMobileMenuOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const handleOpenChat = (c: SavedChat) => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    setChatId(c.id);
    setMessages(c.messages);
    if (profiles.some((p) => p.id === c.profileId)) {
      setActiveId(c.profileId);
    }
    setMobileMenuOpen(false);
  };

  const handleSaveProfile = (profile: SavedZiweiProfile) => {
    setProfiles((prev) => {
      const idx = prev.findIndex((x) => x.id === profile.id);
      const next = idx >= 0 ? prev.map((x) => (x.id === profile.id ? profile : x)) : [profile, ...prev];
      saveProfiles(next);
      return next;
    });
    setActiveId(profile.id);
    setSelectedIndex(null);
  };

  const handleDeleteProfile = (id: string) => {
    setProfiles((prev) => {
      const next = prev.filter((x) => x.id !== id);
      if (!next.length) return prev;
      saveProfiles(next);
      if (activeId === id) setActiveId(next[0].id);
      return next;
    });
  };

  const handleChangeSchool = (cfg: SchoolConfig) => {
    setSchoolConfig(cfg);
    saveSchoolConfig(cfg);
  };

  const toggleTheme = () => {
    const next: AstrolabeTheme = isInk ? "xuan" : "ink";
    setTheme(next);
    saveAstrolabeTheme(next);
  };

  const handleApplyRectifiedHour = (hour: number, minute: number) => {
    handleSaveProfile({
      ...activeProfile,
      hour,
      minute,
      useTrueSolarTime: false,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleExportPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await renderAstrolabePng({
        chart: chartState.chart,
        horoscope: chartState.horoscope,
        activeLayer,
        selectedIndex: effectiveSelectedIndex,
        showFlyingLines,
        theme,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `紫微天机-${activeProfile.name}-${chartState.chart.solarDate}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setExporting(false);
    }
  };

  const stopReading = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  const sendQuestion = async (rawText: string, overridePalaceIndex?: number) => {
    const q = rawText.trim();
    if (!q || loading) return;
    setInput("");

    // 若用户在对话中直接写了出生年月日时辰，自动离线排盘并切换到该命盘！
    let runChart = chartState.chart;
    let runHoro = chartState.horoscope;
    let runProfileId = activeProfile.id;
    let autoChartNote = "";

    const parsedBirth = parseBirthFromText(q);
    if (parsedBirth) {
      try {
        const autoInput = { ...birthHintToInput(parsedBirth), schoolConfig };
        runChart = computeFullZiwei(autoInput);
        runHoro = computeFullHoroscope(autoInput, targetDate, targetHour);
        const now = new Date().toISOString();
        const newProfile: SavedZiweiProfile = {
          ...autoInput,
          id: `auto-${parsedBirth.date}-${parsedBirth.hour}-${parsedBirth.gender}`,
          name: `${parsedBirth.date} ${parsedBirth.gender}命`,
          tag: "案例",
          createdAt: now,
          updatedAt: now,
        };
        handleSaveProfile(newProfile);
        runProfileId = newProfile.id;
        autoChartNote = `已自动精准排盘：${runChart.solarDate} ${runChart.shichen} · ${runChart.gender}命 · ${runChart.fiveElements}`;
      } catch {
        // 解析日期非法时沿用当前命盘
      }
    }

    const pIdx =
      typeof overridePalaceIndex === "number"
        ? overridePalaceIndex
        : parsedBirth
          ? runChart.mingPalaceIndex
          : effectiveSelectedIndex;
    const pObj = runChart.palaces[pIdx] ?? runChart.palaces[runChart.mingPalaceIndex];
    const runPatterns = detectClassicPatterns(runChart);
    const activeSlice = runHoro && activeLayer !== "origin" ? runHoro[activeLayer] : null;
    const chartSummary = `${pObj.name}[${pObj.heavenlyStem}${pObj.earthlyBranch}]${
      activeSlice ? ` · ${targetDate.slice(0, 4)}${activeSlice.label}叠${activeSlice.palaceNames[pObj.index]}` : ""
    }${runPatterns[0] ? ` · ${runPatterns[0].name}` : ""}`;

    const userMsg: ChatTurn = {
      id: `u-${Date.now().toString(36)}`,
      role: "user",
      content: q,
      rawQuestion: q,
      palaceIndex: pObj.index,
      palaceName: pObj.name,
      autoChartNote,
    };
    const asstId = `a-${Date.now().toString(36)}`;
    const asstPlaceholder: ChatTurn = {
      id: asstId,
      role: "assistant",
      content: "",
      palaceIndex: pObj.index,
      palaceName: pObj.name,
      chartSummary,
      statusText: "正在按确定性星盘推演…",
    };

    const nextBase = [...messages, userMsg, asstPlaceholder];
    setMessages(nextBase);
    setLoading(true);

    // 组装多轮历史（稳定 system 前缀确保 oMLX 8GB 热内存 KV 缓存命中）
    const ziweiContext = buildZiweiSystemContext(runChart);
    const focusPrompt = buildZiweiFocusQuestion(runChart, runHoro, {
      palaceIndex: pObj.index,
      activeLayer,
      style,
      question: q,
    });
    const historyForApi = messages
      .filter((m) => !m.error && m.content.trim())
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));
    historyForApi.push({ role: "user", content: focusPrompt });

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    let finalAcc = "";
    let finalError = "";

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          lang: "zh",
          ziweiMode: true,
          ziweiContext,
          messages: historyForApi,
        }),
      });
      if (!res.ok || !res.body) {
        finalError = (await res.text().catch(() => "")) || "断盘服务暂时不可用，请稍后重试。";
        setMessages((prev) =>
          prev.map((m) => (m.id === asstId ? { ...m, error: finalError, statusText: "" } : m)),
        );
        return;
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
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
          setMessages((prev) => prev.map((m) => (m.id === asstId ? { ...m, statusText: obj.text } : m)));
        } else if (obj.type === "text" && obj.text) {
          finalAcc += obj.text;
          const snap = finalAcc;
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: snap, statusText: "" } : m)),
          );
        } else if (obj.type === "text_replace") {
          finalAcc = obj.text ?? "";
          const snap = finalAcc;
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, content: snap, statusText: "" } : m)),
          );
        } else if (obj.type === "error") {
          finalError = obj.text || "推演被中断，请重试。";
          setMessages((prev) =>
            prev.map((m) => (m.id === asstId ? { ...m, error: finalError, statusText: "" } : m)),
          );
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) applyLine(l);
      }
      if (buf.trim()) applyLine(buf);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        finalError = "连接本机推演引擎失败，请稍后重试。";
        setMessages((prev) =>
          prev.map((m) => (m.id === asstId ? { ...m, error: finalError, statusText: "" } : m)),
        );
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
      if (finalAcc.trim()) {
        const finalized = nextBase.map((m) =>
          m.id === asstId ? { ...m, content: finalAcc, statusText: "", error: finalError || undefined } : m,
        );
        saveCurrentChat(finalized, chatId, runProfileId);
      }
    }
  };

  const handleSaveAsNote = (msg: ChatTurn, prevUserText: string) => {
    const snippet = msg.content.replace(/[#*`>\n]+/g, " ").trim().slice(0, 150);
    const note: ZiweiVerificationNote = {
      id: `v-${Date.now().toString(36)}`,
      profileId: activeProfile.id,
      profileName: activeProfile.name,
      palaceName: msg.palaceName || focusPalace.name,
      layer: activeLayer,
      targetDate,
      claim: `${prevUserText.slice(0, 40)} → ${snippet}${msg.content.length > 150 ? "…" : ""}`,
      dueDate: defaultDueDate(),
      verdict: "pending",
      createdAt: new Date().toISOString(),
    };
    setNotes((prev) => {
      const next = [note, ...prev];
      saveVerificationNotes(next);
      return next;
    });
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, savedNote: true } : m)));
  };

  const handleUpdateNote = (id: string, patch: Partial<ZiweiVerificationNote>) => {
    setNotes((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, ...patch } : n));
      saveVerificationNotes(next);
      return next;
    });
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => {
      const next = prev.filter((n) => n.id !== id);
      saveVerificationNotes(next);
      return next;
    });
  };

  const copyAnswer = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // 侧边栏内容（桌面常驻 + 手机抽屉共用）
  const sidebarBody = (
    <div className="flex h-full flex-col">
      {/* 品牌 */}
      <button
        type="button"
        onClick={handleNewChat}
        className="flex items-center gap-2.5 px-2 text-left cursor-pointer"
      >
        <div
          className={`zw-seal h-9 w-9 rounded-xl text-[17px] shadow-xs ${
            isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
          }`}
        >
          微
        </div>
        <div className="leading-tight">
          <div className="font-serif-cn text-[18px] font-bold tracking-wider">紫微天机</div>
          <div className={`text-[10.5px] ${isInk ? "text-slate-500" : "text-[#8C8275]"}`}>
            确定性星盘 · AI 推演
          </div>
        </div>
      </button>

      {/* 新对话按钮（借鉴原建联） */}
      <button
        type="button"
        onClick={handleNewChat}
        className={`mt-6 mb-4 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] font-medium cursor-pointer transition ${
          isInk
            ? "border-white/10 bg-[#181C26] text-slate-100 hover:border-[#EBC87D]/50"
            : "border-[#E3DDD0] bg-white text-[#2C2520] hover:border-[#9E2A2B]/50 shadow-2xs"
        }`}
      >
        <Plus className="w-4 h-4" />
        <span>新推演</span>
        <ArrowUpRight className="w-3.5 h-3.5 ml-auto opacity-45" />
      </button>

      {/* 核心导航 */}
      <nav className="space-y-1 text-[13px]">
        <button
          type="button"
          onClick={() => {
            setChartModalOpen(true);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 cursor-pointer transition ${
            isInk
              ? "text-slate-300 hover:bg-white/[0.06] hover:text-white"
              : "text-[#5C5349] hover:bg-white hover:text-[#2C2520]"
          }`}
        >
          <LayoutGrid className="w-4 h-4 opacity-75" />
          <span>打开 4×4 命盘</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setRectifyOpen(true);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 cursor-pointer transition ${
            isInk
              ? "text-slate-300 hover:bg-white/[0.06] hover:text-white"
              : "text-[#5C5349] hover:bg-white hover:text-[#2C2520]"
          }`}
        >
          <Clock className="w-4 h-4 opacity-75" />
          <span>过往大事定盘</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSynastryOpen(true);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 cursor-pointer transition ${
            isInk
              ? "text-slate-300 hover:bg-white/[0.06] hover:text-white"
              : "text-[#5C5349] hover:bg-white hover:text-[#2C2520]"
          }`}
        >
          <Users className="w-4 h-4 opacity-75" />
          <span>双盘合盘对比</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setVerifyDrawerOpen(true);
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 cursor-pointer transition ${
            isInk
              ? "text-slate-300 hover:bg-white/[0.06] hover:text-white"
              : "text-[#5C5349] hover:bg-white hover:text-[#2C2520]"
          }`}
        >
          <FileClock className="w-4 h-4 opacity-75" />
          <span>应验复盘</span>
          {notes.length > 0 && (
            <span className="ml-auto font-mono text-[11px] opacity-65">{notes.length}</span>
          )}
        </button>
      </nav>

      {/* 我的命盘档案 */}
      <div className="mt-6 space-y-1.5">
        <div className="flex items-center justify-between px-3 text-[11px] opacity-60">
          <span>我的命盘</span>
          <button
            type="button"
            onClick={() => {
              setDrawerTab("editor");
              setDrawerOpen(true);
              setMobileMenuOpen(false);
            }}
            className="hover:opacity-100 cursor-pointer font-medium"
          >
            + 录入
          </button>
        </div>
        <div className="space-y-0.5 max-h-[140px] overflow-y-auto">
          {profiles.map((p) => {
            const active = p.id === activeProfile.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActiveId(p.id);
                  setSelectedIndex(null);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs cursor-pointer transition ${
                  active
                    ? isInk
                      ? "bg-[#EBC87D]/15 text-[#EBC87D] font-semibold"
                      : "bg-[#9E2A2B]/10 text-[#9E2A2B] font-semibold"
                    : isInk
                      ? "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200"
                      : "text-[#6D6357] hover:bg-white hover:text-[#2C2520]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    active ? (isInk ? "bg-[#EBC87D]" : "bg-[#9E2A2B]") : "bg-current opacity-40"
                  }`}
                />
                <span className="truncate">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 最近对话 */}
      <div className="mt-5 flex-1 min-h-0 overflow-y-auto space-y-1">
        <div className="px-3 text-[11px] opacity-60">最近推演</div>
        {savedChats.length > 0 ? (
          savedChats.slice(0, 10).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleOpenChat(c)}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs cursor-pointer transition ${
                c.id === chatId && messages.length > 0
                  ? isInk
                    ? "bg-white/[0.08] text-white"
                    : "bg-white text-[#2C2520] font-medium"
                  : isInk
                    ? "text-slate-400 hover:bg-white/[0.04]"
                    : "text-[#6D6357] hover:bg-white/70"
              }`}
            >
              <span className="truncate">{c.title}</span>
            </button>
          ))
        ) : (
          <p className="px-3 py-1 text-[11.5px] opacity-50 leading-relaxed">
            每一次推演与判断，都会自动留档便于复盘。
          </p>
        )}
      </div>

      {/* 底栏：隐私说明 + 宣纸/玄墨切换 */}
      <div
        className={`mt-4 flex items-center justify-between border-t pt-3 px-2 text-[11px] ${
          isInk ? "border-white/[0.08] text-slate-500" : "border-[#E3DDD0] text-[#8C8275]"
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          离线排盘 · 本机推理
        </span>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="切换主题"
          className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          {isInk ? <Sun className="w-3.5 h-3.5 text-[#EBC87D]" /> : <Moon className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  // 对话框组件（欢迎态居中 / 对话态吸底，完全借鉴原建联的极简质感）
  const composerBox = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendQuestion(input);
      }}
      className={`w-full rounded-2xl border transition-shadow ${
        isInk
          ? "border-white/12 bg-[#161A24] focus-within:border-[#EBC87D]/50 shadow-lg shadow-black/20"
          : "border-[#E2DDD2] bg-white focus-within:border-[#9E2A2B]/45 shadow-[0_6px_28px_rgba(44,37,32,0.05)]"
      }`}
    >
      <textarea
        ref={textareaRef}
        rows={isEmpty ? 3 : 2}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void sendQuestion(input);
          }
        }}
        placeholder={`直接提问，或输入生辰（如：1992年3月22日早8点女，今年事业怎么走）…`}
        className={`w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14.5px] leading-relaxed outline-none ${
          isInk ? "text-slate-100 placeholder:text-slate-500" : "text-[#2C2520] placeholder:text-[#9A9185]"
        }`}
      />

      <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
        {/* 左侧轻参数胶囊：焦点宫位 + 白话/专业 + 展开命盘 */}
        <div className="flex items-center gap-1.5 flex-wrap text-[11.5px]">
          <label
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
              isInk ? "border-white/10 bg-white/[0.04] text-slate-300" : "border-[#E6E0D4] bg-[#FAF8F4] text-[#5C5349]"
            }`}
          >
            <Compass className="w-3 h-3 opacity-65" />
            <select
              aria-label="焦点宫位"
              value={effectiveSelectedIndex}
              onChange={(e) => setSelectedIndex(Number(e.target.value))}
              className="bg-transparent font-serif-cn font-semibold outline-none cursor-pointer"
            >
              {chartState.chart.palaces.map((p) => (
                <option key={p.index} value={p.index} className="text-stone-900">
                  {p.name}[{p.heavenlyStem}{p.earthlyBranch}]
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setStyle((s) => (s === "plain" ? "pro" : "plain"))}
            className={`rounded-lg border px-2 py-1 cursor-pointer transition ${
              isInk
                ? "border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20"
                : "border-[#E6E0D4] bg-[#FAF8F4] text-[#5C5349] hover:border-[#CFC6B5]"
            }`}
          >
            {style === "plain" ? "白话版" : "专业术数版"}
          </button>

          <button
            type="button"
            onClick={() => setChartModalOpen(true)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer transition ${
              isInk
                ? "border-[#EBC87D]/30 bg-[#EBC87D]/10 text-[#EBC87D]"
                : "border-[#9E2A2B]/25 bg-[#9E2A2B]/[0.06] text-[#9E2A2B]"
            }`}
          >
            <LayoutGrid className="w-3 h-3" />
            <span>看命盘</span>
          </button>
        </div>

        {/* 右侧发送/停止圆钮 */}
        {loading ? (
          <button
            type="button"
            onClick={stopReading}
            aria-label="停止推演"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#A4243B] text-white cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="发送推演"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl cursor-pointer transition disabled:opacity-30 ${
              isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
            }`}
          >
            <ArrowUp className="w-4 h-4" />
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
      {/* 桌面常驻侧边栏（借鉴建联 236px 黄金比例） */}
      <aside
        className={`hidden lg:flex w-[240px] shrink-0 flex-col border-r px-4 py-6 sticky top-0 h-dvh ${
          isInk ? "border-[#1E2330] bg-[#12151E]" : "border-[#EAE5DA] bg-[#F3F0E9]"
        }`}
      >
        {sidebarBody}
      </aside>

      {/* 手机侧边抽屉 */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-black/45 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className={`h-full w-[276px] max-w-[82vw] border-r px-4 py-5 shadow-2xl ${
              isInk ? "border-[#1E2330] bg-[#12151E]" : "border-[#EAE5DA] bg-[#F3F0E9]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarBody}
          </div>
        </div>
      )}

      {/* 右侧主舞台 */}
      <div className="flex flex-1 flex-col min-w-0 min-h-dvh">
        {/* 极简顶栏（52px） */}
        <header
          className={`sticky top-0 z-20 flex h-[54px] items-center justify-between gap-2 px-3 sm:px-6 border-b backdrop-blur-md ${
            isInk ? "border-[#1E2330] bg-[#0E1117]/90" : "border-[#EFECE4] bg-[#FAF9F6]/90"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开菜单"
              className={`lg:hidden rounded-lg p-1.5 cursor-pointer ${
                isInk ? "hover:bg-white/10" : "hover:bg-black/5"
              }`}
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawerTab("profiles");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs cursor-pointer transition min-w-0 max-w-[200px] sm:max-w-[320px] ${
                isInk
                  ? "border-white/12 bg-[#161A24] hover:border-[#EBC87D]/45"
                  : "border-[#E3DDD0] bg-white hover:border-[#9E2A2B]/40"
              }`}
            >
              <span className="truncate font-serif-cn font-bold">{activeProfile.name}</span>
              <span className="hidden sm:inline text-[11px] opacity-60 shrink-0">
                {chartState.chart.gender} · {chartState.chart.fiveElements}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-50 shrink-0" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setChartModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-serif-cn font-semibold cursor-pointer transition ${
                isInk
                  ? "border-[#EBC87D]/35 bg-[#EBC87D]/10 text-[#EBC87D] hover:bg-[#EBC87D]/20"
                  : "border-[#9E2A2B]/30 bg-[#9E2A2B]/[0.06] text-[#9E2A2B] hover:bg-[#9E2A2B]/[0.12]"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>命盘</span>
            </button>

            <button
              type="button"
              onClick={handleNewChat}
              title="新推演"
              aria-label="新推演"
              className={`lg:hidden rounded-full border p-1.5 cursor-pointer ${
                isInk ? "border-white/12 bg-[#161A24]" : "border-[#E3DDD0] bg-white"
              }`}
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="切换主题"
              className={`hidden sm:inline-flex rounded-full border p-1.5 cursor-pointer ${
                isInk ? "border-white/12 bg-[#161A24] text-[#EBC87D]" : "border-[#E3DDD0] bg-white text-[#5C5349]"
              }`}
            >
              {isInk ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* 主内容区：欢迎态居中留白 / 对话态优雅滚屏 */}
        {isEmpty ? (
          <main className="mx-auto flex w-full max-w-[760px] flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
            {/* 极简东方星盘徽章 */}
            <div
              className={`mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border shadow-xs ${
                isInk
                  ? "border-[#EBC87D]/25 bg-[#151923] text-[#EBC87D]"
                  : "border-[#E3DAC8] bg-white text-[#9E2A2B]"
              }`}
            >
              <Compass className="w-7 h-7 stroke-[1.5]" />
            </div>

            <h1 className="font-serif-cn text-[26px] sm:text-[34px] font-bold tracking-wide text-center leading-tight">
              把命盘变成可验证的人生推演
            </h1>
            <p
              className={`mt-2.5 text-center text-[13px] sm:text-[14px] max-w-[520px] leading-relaxed ${
                isInk ? "text-slate-400" : "text-[#786E62]"
              }`}
            >
              离线精准排盘、真太阳时与飞星四化，不堆难懂术语，只讲听得懂的现实判断。
            </p>

            {/* 当前绑定命盘摘要微条 */}
            <div
              className={`mt-6 mb-4 flex flex-wrap items-center justify-between gap-2 w-full rounded-xl border px-3.5 py-2.5 text-xs ${
                isInk
                  ? "border-white/[0.08] bg-[#141822] text-slate-300"
                  : "border-[#E6E0D4] bg-[#F5F2EA] text-[#5C5349]"
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <span className="font-serif-cn font-bold">{activeProfile.name}</span>
                <span className="font-mono text-[11px] opacity-75">
                  {chartState.chart.solarDate} {chartState.chart.shichen}
                </span>
                <span className="opacity-75">· {chartState.chart.fiveElements}</span>
                {patterns[0] && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10.5px] font-serif-cn font-semibold ${
                      isInk ? "bg-[#EBC87D]/15 text-[#EBC87D]" : "bg-[#9E2A2B]/10 text-[#9E2A2B]"
                    }`}
                  >
                    {patterns[0].name}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5 shrink-0 text-[11.5px] font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("editor");
                    setDrawerOpen(true);
                  }}
                  className={`cursor-pointer underline underline-offset-2 ${
                    isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"
                  }`}
                >
                  录入我的生辰
                </button>
                <button
                  type="button"
                  onClick={() => setChartModalOpen(true)}
                  className="cursor-pointer opacity-75 hover:opacity-100"
                >
                  看 4×4 盘 ↗
                </button>
              </div>
            </div>

            {/* 核心对话框 */}
            {composerBox}

            {/* 借鉴原建联的 3 张分类引导问题卡 */}
            <div className="mt-7 w-full space-y-3">
              <div className="flex items-center gap-3 text-[11px] tracking-widest opacity-55">
                <span>从一个问题开始</span>
                <span className="h-px flex-1 bg-current opacity-25" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {STARTER_CARDS.map((card) => {
                  const Icon = card.icon;
                  const targetIdx = chartState.chart.palaces.findIndex((p) => p.name === card.palaceName);
                  return (
                    <button
                      key={card.category}
                      type="button"
                      onClick={() => void sendQuestion(card.question, targetIdx >= 0 ? targetIdx : undefined)}
                      className={`group flex flex-col justify-between rounded-2xl border p-3.5 text-left cursor-pointer transition ${
                        isInk
                          ? "border-white/[0.08] bg-[#141822] hover:border-[#EBC87D]/40"
                          : "border-[#E6E0D4] bg-white hover:border-[#9E2A2B]/35 shadow-2xs"
                      }`}
                    >
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold ${
                          isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {card.category}
                      </span>
                      <span className="mt-2 flex items-end justify-between gap-2 text-[12.5px] leading-relaxed opacity-85">
                        <span>{card.question}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-40 group-hover:opacity-100 transition" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </main>
        ) : (
          <main className="flex flex-1 flex-col min-h-0">
            {/* 对话流 */}
            <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
              <div className="mx-auto max-w-[760px] space-y-6">
                {messages.map((m, idx) => {
                  if (m.role === "user") {
                    return (
                      <div key={m.id} className="flex flex-col items-end gap-1.5">
                        {m.autoChartNote && (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              isInk ? "bg-[#52B788]/15 text-[#74C69D]" : "bg-[#2D6A4F]/10 text-[#2D6A4F]"
                            }`}
                          >
                            ✓ {m.autoChartNote}
                          </span>
                        )}
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed ${
                            isInk
                              ? "bg-[#1C2230] text-slate-100"
                              : "bg-[#EFEBE2] text-[#2C2520]"
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  }

                  const prevUser = messages[idx - 1]?.content ?? "";
                  return (
                    <div key={m.id} className="space-y-2.5">
                      {/* 命盘锚点微条 */}
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <div className="flex items-center gap-1.5 opacity-70">
                          <Compass className={`w-3.5 h-3.5 ${isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"}`} />
                          <span className="font-serif-cn">{m.chartSummary || `${focusPalace.name}推演`}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof m.palaceIndex === "number") setSelectedIndex(m.palaceIndex);
                            setChartModalOpen(true);
                          }}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:underline ${
                            isInk ? "text-[#EBC87D]" : "text-[#9E2A2B]"
                          }`}
                        >
                          查看命盘
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>

                      {m.statusText && !m.content && (
                        <div className="text-xs opacity-65 animate-pulse">{m.statusText}</div>
                      )}

                      {m.error && (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                          {m.error}
                        </div>
                      )}

                      {m.content && (
                        <div
                          className={`prose prose-sm sm:prose-base max-w-none leading-[1.8] ${
                            isInk ? "prose-invert" : "prose-stone"
                          }`}
                        >
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                        </div>
                      )}

                      {/* 回答底部轻操作条 */}
                      {m.content && !loading && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11.5px] opacity-75">
                          <button
                            type="button"
                            onClick={() => void copyAnswer(m.id, m.content)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                          >
                            {copiedId === m.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedId === m.id ? "已复制" : "复制"}
                          </button>
                          <button
                            type="button"
                            disabled={m.savedNote}
                            onClick={() => handleSaveAsNote(m, prevUser)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 cursor-pointer ${
                              m.savedNote
                                ? "text-[#2D6A4F] dark:text-[#52B788]"
                                : "hover:bg-black/5 dark:hover:bg-white/10"
                            }`}
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                            {m.savedNote ? "已存入复盘" : "存为应验卡"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={scrollEndRef} />
              </div>
            </div>

            {/* 吸底对话框 */}
            <div
              className={`sticky bottom-0 border-t px-3 py-3 sm:px-6 ${
                isInk ? "border-[#1E2330] bg-[#0E1117]/95" : "border-[#EFECE4] bg-[#FAF9F6]/95"
              }`}
            >
              <div className="mx-auto max-w-[760px]">{composerBox}</div>
            </div>
          </main>
        )}
      </div>

      {/* 按需呼出的完整 4×4 交互命盘弹层（桌面/手机全像素验收版，用完点宫即回对话框提问！） */}
      {chartModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] sm:p-4"
          onClick={() => setChartModalOpen(false)}
        >
          <div
            className={`flex max-h-[94dvh] w-full max-w-[980px] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border shadow-2xl ${
              isInk ? "border-[#232938] bg-[#0D1017]" : "border-[#E0D6C3] bg-[#F3EDE2]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 命盘弹层顶栏 */}
            <div
              className={`flex items-center justify-between gap-2 border-b px-3 sm:px-4 py-2.5 text-xs ${
                isInk ? "border-[#222836] bg-[#11141C]" : "border-[#E0D6C3] bg-[#FCF9F3]"
              }`}
            >
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("school");
                    setDrawerOpen(true);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
                    isInk ? "border-white/10" : "border-[#DFD5C2]"
                  }`}
                >
                  <Settings2 className="w-3 h-3" />
                  <span className="font-serif-cn">{schoolMeta.shortName}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFlyingLines((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
                    showFlyingLines
                      ? isInk
                        ? "border-[#52B788]/45 bg-[#52B788]/12 text-[#74C69D]"
                        : "border-[#2D6A4F]/35 bg-[#2D6A4F]/[0.08] text-[#2D6A4F]"
                      : isInk
                        ? "border-white/10 opacity-60"
                        : "border-[#DFD5C2] opacity-60"
                  }`}
                >
                  <GitBranch className="w-3 h-3" />
                  飞星
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdjectiveStars((v) => !v)}
                  className={`hidden sm:inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
                    showAdjectiveStars
                      ? isInk
                        ? "border-[#EBC87D]/35 bg-[#EBC87D]/10 text-[#EBC87D]"
                        : "border-[#9E2A2B]/25 bg-[#9E2A2B]/[0.06] text-[#9E2A2B]"
                      : isInk
                        ? "border-white/10 opacity-60"
                        : "border-[#DFD5C2] opacity-60"
                  }`}
                >
                  {showAdjectiveStars ? "全星" : "精简"}
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExportPng()}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 cursor-pointer ${
                    isInk ? "border-white/10" : "border-[#DFD5C2]"
                  }`}
                >
                  <Download className="w-3 h-3" />
                  存图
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
                aria-label="关闭命盘"
                className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 命盘主体 */}
            <div className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden sm:p-3 space-y-2.5">
              {mobileFocus ? (
                <div className="sm:hidden p-2">
                  <MobilePalaceReader
                    chart={chartState.chart}
                    horoscope={chartState.horoscope}
                    activeLayer={activeLayer}
                    selectedIndex={effectiveSelectedIndex}
                    onSelectPalace={(idx) => setSelectedIndex(idx)}
                    theme={theme}
                  />
                </div>
              ) : null}

              <div className={mobileFocus ? "hidden sm:block" : "block"}>
                <AstrolabeGrid
                  chart={chartState.chart}
                  horoscope={chartState.horoscope}
                  activeLayer={activeLayer}
                  selectedIndex={effectiveSelectedIndex}
                  onSelectPalace={(idx) => setSelectedIndex(idx)}
                  showFlyingLines={showFlyingLines}
                  showAdjectiveStars={showAdjectiveStars}
                  theme={theme}
                />
              </div>

              <div className="px-2 pb-2 sm:px-0 sm:pb-0">
                <HoroscopeBar
                  chart={chartState.chart}
                  horoscope={chartState.horoscope}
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

            {/* 底部：选好宫位一键回对话框问 AI */}
            <div
              className={`flex items-center justify-between gap-2 border-t px-4 py-2.5 text-xs ${
                isInk ? "border-[#222836] bg-[#11141C]" : "border-[#E0D6C3] bg-[#FCF9F3]"
              }`}
            >
              <span className="font-serif-cn truncate">
                已选：<strong>{focusPalace.name}</strong>[{focusPalace.heavenlyStem}
                {focusPalace.earthlyBranch}]
              </span>
              <button
                type="button"
                onClick={() => {
                  setChartModalOpen(false);
                  void sendQuestion(
                    `请深度解读我的「${focusPalace.name}」[${focusPalace.heavenlyStem}${focusPalace.earthlyBranch}]以及${targetDate.slice(0, 4)}年流年引动，给出具体机会、风险与建议。`,
                    focusPalace.index,
                  );
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 font-serif-cn font-bold cursor-pointer shrink-0 ${
                  isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                解读「{focusPalace.name}」
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 应验复盘抽屉 */}
      {verifyDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]"
          onClick={() => setVerifyDrawerOpen(false)}
        >
          <div
            className={`flex h-full w-full max-w-md flex-col border-l shadow-2xl ${
              isInk ? "border-[#232938] bg-[#12151E]" : "border-[#E2D9C8] bg-[#FCF9F3]"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-white/10 px-4 py-3">
              <span className="font-serif-cn text-sm font-bold">应验复盘记录 ({notes.length})</span>
              <button
                type="button"
                onClick={() => setVerifyDrawerOpen(false)}
                className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
              {notes.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center opacity-65 leading-relaxed">
                  暂无应验复盘记录。
                  <br />
                  每次推演后点下方「存为应验卡」，到期即可回访打勾校准准度。
                </div>
              ) : (
                notes.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      isInk ? "border-white/10 bg-[#171B26]" : "border-[#E6DEC9] bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] opacity-65">
                      <span>
                        {n.profileName} · {n.palaceName} · 复盘 {n.dueDate}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        className="text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="leading-relaxed">{n.claim}</div>
                    <div className="flex items-center gap-1.5">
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
                          onClick={() => handleUpdateNote(n.id, { verdict: v })}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                            n.verdict === v
                              ? v === "hit"
                                ? "border-[#2D6A4F] bg-[#2D6A4F]/15 text-[#2D6A4F] dark:text-[#52B788] font-semibold"
                                : v === "partial"
                                  ? "border-amber-600 bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold"
                                  : "border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold"
                              : "border-stone-300 dark:border-white/10 opacity-70"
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
          </div>
        </div>
      )}

      {/* 命盘档案 / 录入生辰 / 流派规则抽屉 */}
      <ProfileDrawer
        key={`${drawerOpen ? "open" : "closed"}-${drawerTab}`}
        open={drawerOpen}
        initialTab={drawerTab}
        profiles={profiles}
        activeProfileId={activeProfile.id}
        schoolConfig={schoolConfig}
        theme={theme}
        onClose={() => setDrawerOpen(false)}
        onSelectProfile={(id) => {
          setActiveId(id);
          setSelectedIndex(null);
        }}
        onSaveProfile={handleSaveProfile}
        onDeleteProfile={handleDeleteProfile}
        onChangeSchool={handleChangeSchool}
      />

      {/* 过往大事定盘校时 */}
      <RectificationModal
        key={rectifyOpen ? `rect-${activeProfile.id}` : "rect-closed"}
        open={rectifyOpen}
        profile={activeProfile}
        schoolConfig={schoolConfig}
        theme={theme}
        onClose={() => setRectifyOpen(false)}
        onApplyHour={handleApplyRectifiedHour}
      />

      {/* 双盘合盘对比 */}
      <SynastryModal
        key={synastryOpen ? `syn-${activeProfile.id}` : "syn-closed"}
        open={synastryOpen}
        profiles={profiles}
        activeProfileId={activeProfile.id}
        schoolConfig={schoolConfig}
        theme={theme}
        onClose={() => setSynastryOpen(false)}
      />
    </div>
  );
}
