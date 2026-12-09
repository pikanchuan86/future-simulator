"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  Clock,
  Compass,
  Download,
  Eye,
  GitBranch,
  LayoutGrid,
  Moon,
  Plus,
  Settings2,
  Sparkles,
  SquareMenu,
  Sun,
  Users,
} from "lucide-react";
import {
  DEFAULT_SCHOOL_CONFIG,
  SAMPLE_PROFILE,
  SCHOOLS,
  computeFullHoroscope,
  computeFullZiwei,
  loadAstrolabeTheme,
  loadProfiles,
  loadSchoolConfig,
  loadVerificationNotes,
  renderAstrolabePng,
  saveAstrolabeTheme,
  saveProfiles,
  saveSchoolConfig,
  saveVerificationNotes,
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
import { ZiweiAiPanel } from "./ZiweiAiPanel";

type Props = {
  onSwitchToFuture: () => void;
};

function currentIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function ZiweiWorkbench({ onSwitchToFuture }: Props) {
  const [profiles, setProfiles] = useState<SavedZiweiProfile[]>([SAMPLE_PROFILE]);
  const [activeId, setActiveId] = useState<string>(SAMPLE_PROFILE.id);
  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>(DEFAULT_SCHOOL_CONFIG);
  const [theme, setTheme] = useState<AstrolabeTheme>("xuan");
  const [notes, setNotes] = useState<ZiweiVerificationNote[]>([]);

  const [activeLayer, setActiveLayer] = useState<HoroscopeLayer>("yearly");
  const [targetDate, setTargetDate] = useState<string>("2026-12-09");
  const [targetHour, setTargetHour] = useState<number>(12);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [showFlyingLines, setShowFlyingLines] = useState<boolean>(true);
  const [showAdjectiveStars, setShowAdjectiveStars] = useState<boolean>(true);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<"profiles" | "editor" | "school">("profiles");
  const [rectifyOpen, setRectifyOpen] = useState<boolean>(false);
  const [synastryOpen, setSynastryOpen] = useState<boolean>(false);
  const [mobileFocus, setMobileFocus] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  // 客户端挂载后异步恢复本地档案与偏好（零 hydration 不一致，避免同步 setState-in-effect）
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const saved = loadProfiles();
      setProfiles(saved);
      setActiveId(saved[0]?.id ?? SAMPLE_PROFILE.id);
      setSchoolConfig(loadSchoolConfig());
      setTheme(loadAstrolabeTheme());
      setNotes(loadVerificationNotes());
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
      const mergedInput = { ...activeProfile, schoolConfig };
      const chart = computeFullZiwei(mergedInput);
      const horoscope = computeFullHoroscope(mergedInput, targetDate, targetHour);
      return { chart, horoscope, error: "" };
    } catch (err) {
      return {
        chart: computeFullZiwei({ ...SAMPLE_PROFILE, schoolConfig }),
        horoscope: computeFullHoroscope({ ...SAMPLE_PROFILE, schoolConfig }, targetDate, targetHour),
        error: err instanceof Error ? err.message : "排盘参数有误，请检查出生日期或闰月设置。",
      };
    }
  }, [activeProfile, schoolConfig, targetDate, targetHour]);

  const effectiveSelectedIndex =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < 12
      ? selectedIndex
      : chartState.chart.mingPalaceIndex;

  // 桌面快捷键：←/→ 切宫，1-6 切六层运限，F 开关飞星线，T 切换宣纸/墨玉主题
  useEffect(() => {
    const layers: HoroscopeLayer[] = ["origin", "decadal", "yearly", "monthly", "daily", "hourly"];
    const onKeyDown = (e: KeyboardEvent) => {
      if (drawerOpen || rectifyOpen || synastryOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedIndex((prev) => (((prev ?? chartState.chart.mingPalaceIndex) + 1) % 12));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedIndex((prev) => (((prev ?? chartState.chart.mingPalaceIndex) + 11) % 12));
      } else if (e.key >= "1" && e.key <= "6") {
        const nextLayer = layers[Number(e.key) - 1];
        if (nextLayer) setActiveLayer(nextLayer);
      } else if (e.key === "f" || e.key === "F") {
        setShowFlyingLines((v) => !v);
      } else if (e.key === "t" || e.key === "T") {
        setTheme((prev) => {
          const next: AstrolabeTheme = prev === "ink" ? "xuan" : "ink";
          saveAstrolabeTheme(next);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen, rectifyOpen, synastryOpen, chartState.chart.mingPalaceIndex]);

  const isInk = theme === "ink";
  const schoolMeta = SCHOOLS[schoolConfig.school] ?? SCHOOLS.default;

  const handleSaveProfile = (profile: SavedZiweiProfile) => {
    setProfiles((prev) => {
      const idx = prev.findIndex((x) => x.id === profile.id);
      const next = idx >= 0 ? prev.map((x) => (x.id === profile.id ? profile : x)) : [profile, ...prev];
      saveProfiles(next);
      return next;
    });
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

  const handleAddNote = (note: ZiweiVerificationNote) => {
    setNotes((prev) => {
      const next = [note, ...prev];
      saveVerificationNotes(next);
      return next;
    });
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

  const handleApplyRectifiedHour = (hour: number, minute: number) => {
    const updated: SavedZiweiProfile = {
      ...activeProfile,
      hour,
      minute,
      useTrueSolarTime: false,
      updatedAt: new Date().toISOString(),
    };
    handleSaveProfile(updated);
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
      a.download = `建联紫微-${activeProfile.name}-${chartState.chart.solarDate}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className={`min-h-dvh flex flex-col transition-colors duration-200 ${
        isInk ? "zw-surface-ink text-slate-100" : "zw-surface-xuan text-[#2C2520]"
      }`}
    >
      {/* 极简三区顶栏（克制呼吸感，告别杂乱工具条） */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isInk
            ? "border-[#1E2330] bg-[#0B0D12]/88"
            : "border-[#E2D9C8] bg-[#F3EDE2]/88"
        }`}
      >
        <div className="mx-auto flex max-w-[1520px] items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
          {/* 左：篆印品牌 + 极简双模分段器 */}
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <div className="flex items-center gap-2">
              <div
                className={`zw-seal h-8 w-8 rounded-lg text-[15px] shadow-xs ${
                  isInk
                    ? "bg-[#EBC87D] text-[#0B0D12]"
                    : "bg-[#9E2A2B] text-[#FCF9F3]"
                }`}
              >
                建
              </div>
              <div className="leading-tight hidden md:block">
                <div className="font-serif-cn text-[15px] font-bold tracking-wider">建联 · 紫微天机</div>
              </div>
            </div>

            <div
              className={`inline-flex items-center rounded-xl border p-0.5 text-xs ${
                isInk ? "border-white/[0.08] bg-[#11141C]" : "border-[#DFD5C2] bg-[#FCF9F3]"
              }`}
              role="tablist"
              aria-label="工作台模式"
            >
              <button
                type="button"
                role="tab"
                aria-selected={true}
                className={`inline-flex items-center gap-1 rounded-[9px] px-2.5 py-1 font-serif-cn font-bold cursor-pointer ${
                  isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                紫微命盘
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={false}
                onClick={onSwitchToFuture}
                className={`inline-flex items-center gap-1 rounded-[9px] px-2.5 py-1 font-serif-cn cursor-pointer transition ${
                  isInk ? "text-slate-400 hover:text-slate-200" : "text-[#6D6357] hover:text-[#2C2520]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                未来推演
              </button>
            </div>
          </div>

          {/* 中：当前命盘药丸 + 新建排盘 */}
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setDrawerTab("profiles");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs cursor-pointer transition min-w-0 ${
                isInk
                  ? "border-white/12 bg-[#11141C] hover:border-[#EBC87D]/40"
                  : "border-[#DFD5C2] bg-[#FCF9F3] hover:border-[#9E2A2B]/40"
              }`}
            >
              <span className="max-w-[110px] sm:max-w-[200px] truncate font-serif-cn font-bold">
                {activeProfile.name}
              </span>
              <span className="hidden lg:inline opacity-60 font-mono text-[11px]">
                {chartState.chart.solarDate} {chartState.chart.shichen}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-55 shrink-0" />
            </button>

            <button
              type="button"
              title="新建排盘"
              onClick={() => {
                setDrawerTab("editor");
                setDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 sm:px-3 py-1.5 text-xs font-serif-cn font-bold cursor-pointer transition ${
                isInk ? "bg-[#EBC87D] text-[#0B0D12]" : "bg-[#9E2A2B] text-[#FCF9F3]"
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">排新盘</span>
            </button>
          </div>

          {/* 右：定盘 · 合盘 · 存图 · 主题 */}
          <div className="flex items-center gap-1 text-xs shrink-0">
            <button
              type="button"
              onClick={() => setRectifyOpen(true)}
              title="过往大事定盘校时"
              className={`inline-flex items-center gap-1 rounded-xl border px-2 sm:px-2.5 py-1.5 cursor-pointer transition ${
                isInk
                  ? "border-white/10 hover:bg-white/[0.06]"
                  : "border-[#DFD5C2] bg-[#FCF9F3] hover:bg-[#EFE7D8]"
              }`}
            >
              <Clock className="w-3.5 h-3.5 opacity-70" />
              <span className="hidden sm:inline font-serif-cn">定盘</span>
            </button>

            <button
              type="button"
              onClick={() => setSynastryOpen(true)}
              title="双盘合盘对比"
              className={`inline-flex items-center gap-1 rounded-xl border px-2 sm:px-2.5 py-1.5 cursor-pointer transition ${
                isInk
                  ? "border-white/10 hover:bg-white/[0.06]"
                  : "border-[#DFD5C2] bg-[#FCF9F3] hover:bg-[#EFE7D8]"
              }`}
            >
              <Users className="w-3.5 h-3.5 opacity-70" />
              <span className="hidden sm:inline font-serif-cn">合盘</span>
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportPng()}
              title="导出高清 2x PNG 排盘长图"
              className={`inline-flex items-center gap-1 rounded-xl border px-2 sm:px-2.5 py-1.5 cursor-pointer disabled:opacity-50 transition ${
                isInk
                  ? "border-white/10 hover:bg-white/[0.06]"
                  : "border-[#DFD5C2] bg-[#FCF9F3] hover:bg-[#EFE7D8]"
              }`}
            >
              <Download className="w-3.5 h-3.5 opacity-70" />
              <span className="hidden md:inline font-serif-cn">{exporting ? "导出中" : "存图"}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={isInk ? "切换宣纸暖白" : "切换玄墨鎏金"}
              aria-label="切换主题"
              className={`inline-flex items-center justify-center rounded-xl border p-1.5 cursor-pointer transition ${
                isInk
                  ? "border-white/12 bg-[#11141C] text-[#EBC87D] hover:bg-white/10"
                  : "border-[#DFD5C2] bg-[#FCF9F3] text-[#5C5349] hover:bg-[#EFE7D8]"
              }`}
            >
              {isInk ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* 错误提示条 */}
      {chartState.error && (
        <div className="mx-auto mt-2 w-full max-w-[1520px] px-3 sm:px-5">
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {chartState.error}
          </div>
        </div>
      )}

      {/* 主工作区：桌面左右双栏 / 手机上下自然流 */}
      <main className="mx-auto w-full max-w-[1520px] flex-1 px-2.5 py-3 sm:px-5 sm:py-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 左侧 8 列：盘面微工具条 + 4×4 交互命盘 + 五层运限时间轴 */}
          <section className="lg:col-span-8 space-y-3 min-w-0">
            {/* 盘面上方极简微工具条（流派 / 飞星线 / 全星 / 手机单宫切） */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("school");
                    setDrawerOpen(true);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] cursor-pointer transition ${
                    isInk
                      ? "border-white/10 bg-[#11141C] text-slate-300 hover:border-white/20"
                      : "border-[#DFD5C2] bg-[#FCF9F3] text-[#5C5349] hover:border-[#CBBFA8]"
                  }`}
                >
                  <Settings2 className="w-3 h-3 opacity-70" />
                  <span className="font-serif-cn">{schoolMeta.shortName}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowFlyingLines((v) => !v)}
                  aria-pressed={showFlyingLines}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] cursor-pointer transition ${
                    showFlyingLines
                      ? isInk
                        ? "border-[#52B788]/45 bg-[#52B788]/12 text-[#74C69D]"
                        : "border-[#2D6A4F]/35 bg-[#2D6A4F]/[0.08] text-[#2D6A4F]"
                      : isInk
                        ? "border-white/10 text-slate-500"
                        : "border-[#DFD5C2] bg-[#FCF9F3] text-[#9A8F80]"
                  }`}
                >
                  <GitBranch className="w-3 h-3" />
                  <span>飞星线</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAdjectiveStars((v) => !v)}
                  aria-pressed={showAdjectiveStars}
                  className={`hidden sm:inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] cursor-pointer transition ${
                    showAdjectiveStars
                      ? isInk
                        ? "border-white/15 bg-white/[0.06] text-slate-200"
                        : "border-[#CBBFA8] bg-[#EFE7D8] text-[#2C2520]"
                      : isInk
                        ? "border-white/10 text-slate-500"
                        : "border-[#DFD5C2] bg-[#FCF9F3] text-[#9A8F80]"
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>{showAdjectiveStars ? "全星" : "精简"}</span>
                </button>
              </div>

              {/* 手机端专属视图切换 */}
              <div
                className={`inline-flex sm:hidden rounded-xl border p-0.5 ${
                  isInk ? "border-white/10 bg-[#11141C]" : "border-[#DFD5C2] bg-[#FCF9F3]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setMobileFocus(false)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] cursor-pointer ${
                    !mobileFocus
                      ? isInk
                        ? "bg-[#EBC87D] text-[#0B0D12] font-bold"
                        : "bg-[#9E2A2B] text-[#FCF9F3] font-bold"
                      : "opacity-65"
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  4×4 全盘
                </button>
                <button
                  type="button"
                  onClick={() => setMobileFocus(true)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] cursor-pointer ${
                    mobileFocus
                      ? isInk
                        ? "bg-[#EBC87D] text-[#0B0D12] font-bold"
                        : "bg-[#9E2A2B] text-[#FCF9F3] font-bold"
                      : "opacity-65"
                  }`}
                >
                  <SquareMenu className="w-3 h-3" />
                  大字单宫
                </button>
              </div>
            </div>

            {mobileFocus ? (
              <div className="sm:hidden">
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
          </section>

          {/* 右侧 4 列：AI 断盘 / 本宫详析 / 应验复盘 */}
          <aside className="lg:col-span-4 lg:sticky lg:top-[68px] min-w-0">
            <ZiweiAiPanel
              chart={chartState.chart}
              horoscope={chartState.horoscope}
              activeLayer={activeLayer}
              selectedIndex={effectiveSelectedIndex}
              profileId={activeProfile.id}
              theme={theme}
              notes={notes}
              onSelectPalace={(idx) => setSelectedIndex(idx)}
              onAddNote={handleAddNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
            />
          </aside>
        </div>
      </main>

      {/* 命盘档案 / 新建编辑 / 流派规则抽屉 */}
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
