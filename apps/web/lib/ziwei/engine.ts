// 确定性紫微斗数排盘核心引擎（基于 iztro 2.5.8 + 离线真太阳时 + 多流派四化 + 五层运限 + 飞星计算）。
// 原则：一切排盘、四化、三方四正、飞星与叠盘 100% 离线确定性计算，LLM 只负责基于盘面事实深度断事。
import { astro } from "iztro";
import {
  DEFAULT_SCHOOL_CONFIG,
  MUTAGEN_ORDER,
  SCHOOLS,
  iztroMutagenConfig,
  mutagenTableForSchool,
  type HeavenlyStem,
  type MutagenType,
  type SchoolConfig,
} from "./schools";
import { toTrueSolarTime, type TrueSolarResult } from "./solar-time";
import { detectClassicPatterns } from "./patterns";
import { matchZiweiClassics } from "./classics-ziwei";
import { analyzeBaziFromChart, computeBaziDayun, findActiveDayun } from "./bazi-classics";

export type Gender = "男" | "女";
export type CalendarType = "solar" | "lunar";
export type HoroscopeLayer = "origin" | "decadal" | "yearly" | "monthly" | "daily" | "hourly";

export type ZiweiProfileInput = {
  id?: string;
  name?: string;
  tag?: string;
  calendar: CalendarType;
  date: string; // 公历或农历 YYYY-MM-DD
  isLeapMonth?: boolean; // 农历闰月
  hour: number; // 0-23
  minute: number; // 0-59
  gender: Gender;
  useTrueSolarTime: boolean;
  cityName?: string;
  longitude?: number; // 东经为正
  tzOffset?: number; // 默认 8
  schoolConfig?: Partial<SchoolConfig>;
};

export type StarInfo = {
  name: string;
  type: string;
  brightness: string;
  mutagen: string; // 生年四化：禄/权/科/忌 或 ""
};

export type SelfMutagenItem = {
  mutagen: MutagenType;
  star: string;
};

export type PalaceDetail = {
  index: number; // 0=寅 .. 11=丑
  name: string; // 本命宫名
  heavenlyStem: HeavenlyStem;
  earthlyBranch: string;
  isBodyPalace: boolean;
  isOriginalPalace: boolean; // 来因宫
  majorStars: StarInfo[];
  minorStars: StarInfo[];
  adjectiveStars: StarInfo[];
  changsheng12: string;
  boshi12: string;
  jiangqian12: string;
  suiqian12: string;
  decadal: {
    range: [number, number];
    heavenlyStem: string;
    earthlyBranch: string;
  };
  ages: number[];
  // 本宫天干飞四化落本宫（离心自化）与落对宫（向心自化）
  outwardSelfMutagens: SelfMutagenItem[];
  inwardSelfMutagens: SelfMutagenItem[];
};

export type FlyingRay = {
  fromIndex: number;
  fromStem: HeavenlyStem;
  toIndex: number;
  toPalaceName: string;
  star: string;
  mutagen: MutagenType;
  isOutwardSelf: boolean; // 离心自化（落本宫）
  isInwardOpposite: boolean; // 向心自化（落对宫）
};

export type SurroundedIndices = {
  target: number;
  opposite: number; // 对宫 (index + 6) % 12
  wealth: number; // 三合之一 (index + 8) % 12
  career: number; // 三合之二 (index + 4) % 12
};

export type HoroscopeSlice = {
  layer: Exclude<HoroscopeLayer, "origin">;
  label: string;
  index: number; // 该运限命宫所在宫位索引
  heavenlyStem: HeavenlyStem;
  earthlyBranch: string;
  palaceNames: string[]; // 长度 12，对应 index 0..11 的叠宫名
  mutagen: [string, string, string, string] | string[]; // [禄, 权, 科, 忌] 星名
  starsByPalace: Array<Array<{ name: string; type: string }>>; // 长度 12 的流曜
  nominalAge?: number;
};

export type HoroscopeSnapshot = {
  targetDate: string; // YYYY-MM-DD
  targetHour: number; // 0-23
  lunarDate: string;
  nominalAge: number;
  decadal: HoroscopeSlice;
  age: {
    index: number;
    nominalAge: number;
    heavenlyStem: string;
    earthlyBranch: string;
    palaceNames: string[];
  };
  yearly: HoroscopeSlice;
  monthly: HoroscopeSlice;
  daily: HoroscopeSlice;
  hourly: HoroscopeSlice;
};

export type ZiweiFullChart = {
  input: ZiweiProfileInput;
  schoolConfig: SchoolConfig;
  trueSolar: TrueSolarResult | null;
  solarDate: string;
  lunarDate: string;
  bazi: string;
  shichen: string;
  timeRange: string;
  zodiac: string;
  sign: string;
  gender: Gender;
  soul: string; // 命主
  body: string; // 身主
  fiveElements: string; // 五行局
  mingPalaceIndex: number;
  bodyPalaceIndex: number;
  originalPalaceIndex: number; // 来因宫索引
  palaces: PalaceDetail[];
};

const SHICHEN = [
  "早子", "丑", "寅", "卯", "辰", "巳",
  "午", "未", "申", "酉", "戌", "亥", "晚子",
];

// 24 时制小时 → iztro 时辰索引(0=早子 00:00-01:00 … 11=亥 … 12=晚子 23:00-24:00)
export function hourToTimeIndex(hour: number): number {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  if (h === 23) return 12;
  return Math.floor((h + 1) / 2);
}

export function timeIndexLabel(i: number): string {
  return (SHICHEN[i] ?? "未知") + "时";
}

export function surroundedIndices(index: number): SurroundedIndices {
  const target = ((index % 12) + 12) % 12;
  return {
    target,
    opposite: (target + 6) % 12,
    career: (target + 4) % 12,
    wealth: (target + 8) % 12,
  };
}

/**
 * 传统 4×4 排盘宫格坐标映射（行 0..3，列 0..3）。
 * 顶行左到右：巳(3) 午(4) 未(5) 申(6)
 * 右列上到下：申(6) 酉(7) 戌(8) 亥(9)
 * 底行右到左：亥(9) 子(10) 丑(11) 寅(0)
 * 左列下到上：寅(0) 卯(1) 辰(2) 巳(3)
 */
export const PALACE_GRID_POS: Record<number, { row: number; col: number }> = {
  3: { row: 0, col: 0 }, // 巳
  4: { row: 0, col: 1 }, // 午
  5: { row: 0, col: 2 }, // 未
  6: { row: 0, col: 3 }, // 申
  2: { row: 1, col: 0 }, // 辰
  7: { row: 1, col: 3 }, // 酉
  1: { row: 2, col: 0 }, // 卯
  8: { row: 2, col: 3 }, // 戌
  0: { row: 3, col: 0 }, // 寅
  11: { row: 3, col: 1 }, // 丑
  10: { row: 3, col: 2 }, // 子
  9: { row: 3, col: 3 }, // 亥
};

function applySchoolConfig(cfg: SchoolConfig): void {
  const meta = SCHOOLS[cfg.school] ?? SCHOOLS.default;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  astro.config({
    algorithm: meta.iztroAlgorithm,
    yearDivide: cfg.yearDivide,
    horoscopeDivide: cfg.horoscopeDivide,
    dayDivide: cfg.dayDivide,
    ageDivide: cfg.ageDivide,
    mutagens: iztroMutagenConfig(cfg.school) as any,
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

function resolveAstrolabe(input: ZiweiProfileInput) {
  const cfg: SchoolConfig = {
    ...DEFAULT_SCHOOL_CONFIG,
    ...(input.schoolConfig ?? {}),
  };
  applySchoolConfig(cfg);

  let effectiveDate = input.date;
  let effectiveHour = input.hour;
  let trueSolar: TrueSolarResult | null = null;

  if (input.calendar === "solar" && input.useTrueSolarTime && typeof input.longitude === "number") {
    trueSolar = toTrueSolarTime(
      input.date,
      input.hour,
      input.minute ?? 0,
      input.longitude,
      input.tzOffset ?? 8,
    );
    effectiveDate = trueSolar.solarDate;
    effectiveHour = trueSolar.hour;
  }

  const ti = hourToTimeIndex(effectiveHour);
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const raw: any =
    input.calendar === "lunar"
      ? astro.byLunar(effectiveDate, ti, input.gender, Boolean(input.isLeapMonth), true, "zh-CN")
      : astro.bySolar(effectiveDate, ti, input.gender, true, "zh-CN");
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return { raw, cfg, trueSolar, ti };
}

function findStarPalaceIndex(palaces: Pick<PalaceDetail, "index" | "majorStars" | "minorStars">[], starName: string): number {
  for (const p of palaces) {
    if (p.majorStars.some((s) => s.name === starName) || p.minorStars.some((s) => s.name === starName)) {
      return p.index;
    }
  }
  return -1;
}

/**
 * 计算任意宫位（或任意天干）在当前命盘上的四化飞星落宫。
 */
export function computeFlyingRays(
  palaces: PalaceDetail[],
  fromIndex: number,
  school: SchoolConfig["school"] = "default",
  overrideStem?: HeavenlyStem,
): FlyingRay[] {
  const fromPalace = palaces[fromIndex];
  if (!fromPalace) return [];
  const stem = overrideStem ?? fromPalace.heavenlyStem;
  const table = mutagenTableForSchool(school);
  const stars = table[stem];
  if (!stars) return [];

  const oppositeIndex = (fromIndex + 6) % 12;
  const rays: FlyingRay[] = [];
  stars.forEach((star, i) => {
    const toIndex = findStarPalaceIndex(palaces, star);
    if (toIndex < 0) return;
    rays.push({
      fromIndex,
      fromStem: stem,
      toIndex,
      toPalaceName: palaces[toIndex].name,
      star,
      mutagen: MUTAGEN_ORDER[i],
      isOutwardSelf: toIndex === fromIndex,
      isInwardOpposite: toIndex === oppositeIndex,
    });
  });
  return rays;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function computeFullZiwei(input: ZiweiProfileInput): ZiweiFullChart {
  const { raw, cfg, trueSolar, ti } = resolveAstrolabe(input);

  const palaces: PalaceDetail[] = raw.palaces.map((p: any) => ({
    index: p.index,
    name: p.name,
    heavenlyStem: p.heavenlyStem as HeavenlyStem,
    earthlyBranch: p.earthlyBranch,
    isBodyPalace: Boolean(p.isBodyPalace),
    isOriginalPalace: Boolean(p.isOriginalPalace),
    majorStars: (p.majorStars ?? []).map((s: any) => ({
      name: s.name,
      type: s.type ?? "major",
      brightness: s.brightness ?? "",
      mutagen: s.mutagen ?? "",
    })),
    minorStars: (p.minorStars ?? []).map((s: any) => ({
      name: s.name,
      type: s.type ?? "minor",
      brightness: s.brightness ?? "",
      mutagen: s.mutagen ?? "",
    })),
    adjectiveStars: (p.adjectiveStars ?? []).map((s: any) => ({
      name: s.name,
      type: s.type ?? "adjective",
      brightness: s.brightness ?? "",
      mutagen: "",
    })),
    changsheng12: p.changsheng12 ?? "",
    boshi12: p.boshi12 ?? "",
    jiangqian12: p.jiangqian12 ?? "",
    suiqian12: p.suiqian12 ?? "",
    decadal: {
      range: [p.decadal?.range?.[0] ?? 0, p.decadal?.range?.[1] ?? 0],
      heavenlyStem: p.decadal?.heavenlyStem ?? "",
      earthlyBranch: p.decadal?.earthlyBranch ?? "",
    },
    ages: Array.isArray(p.ages) ? p.ages : [],
    outwardSelfMutagens: [],
    inwardSelfMutagens: [],
  }));

  // 为 12 宫全部预计算离心自化（落本宫）与向心自化（射入对宫）
  for (const p of palaces) {
    const rays = computeFlyingRays(palaces, p.index, cfg.school);
    p.outwardSelfMutagens = rays
      .filter((r) => r.isOutwardSelf)
      .map((r) => ({ mutagen: r.mutagen, star: r.star }));
    p.inwardSelfMutagens = rays
      .filter((r) => r.isInwardOpposite)
      .map((r) => ({ mutagen: r.mutagen, star: r.star }));
  }

  const mingPalaceIndex = palaces.findIndex((p) => p.name === "命宫");
  const bodyPalaceIndex = palaces.findIndex((p) => p.isBodyPalace);
  const originalPalaceIndex = palaces.findIndex((p) => p.isOriginalPalace);

  return {
    input,
    schoolConfig: cfg,
    trueSolar,
    solarDate: raw.solarDate,
    lunarDate: raw.lunarDate,
    bazi: raw.chineseDate,
    shichen: timeIndexLabel(ti),
    timeRange: raw.timeRange ?? "",
    zodiac: raw.zodiac ?? "",
    sign: raw.sign ?? "",
    gender: input.gender,
    soul: raw.soul ?? "",
    body: raw.body ?? "",
    fiveElements: raw.fiveElementsClass ?? "",
    mingPalaceIndex: mingPalaceIndex >= 0 ? mingPalaceIndex : 0,
    bodyPalaceIndex: bodyPalaceIndex >= 0 ? bodyPalaceIndex : 0,
    originalPalaceIndex: originalPalaceIndex >= 0 ? originalPalaceIndex : 0,
    palaces,
  };
}

function mapSlice(
  layer: Exclude<HoroscopeLayer, "origin">,
  label: string,
  rawSlice: any,
): HoroscopeSlice {
  return {
    layer,
    label,
    index: typeof rawSlice?.index === "number" ? rawSlice.index : 0,
    heavenlyStem: (rawSlice?.heavenlyStem ?? "甲") as HeavenlyStem,
    earthlyBranch: rawSlice?.earthlyBranch ?? "",
    palaceNames: Array.isArray(rawSlice?.palaceNames) ? rawSlice.palaceNames : [],
    mutagen: Array.isArray(rawSlice?.mutagen) ? rawSlice.mutagen : [],
    starsByPalace: Array.isArray(rawSlice?.stars)
      ? rawSlice.stars.map((arr: any[]) =>
          (arr ?? []).map((s: any) => ({ name: s.name, type: s.type ?? "" })),
        )
      : Array.from({ length: 12 }, () => []),
  };
}

export function computeFullHoroscope(
  input: ZiweiProfileInput,
  targetDate: string,
  targetHour = 12,
): HoroscopeSnapshot {
  const { raw } = resolveAstrolabe(input);
  const ti = hourToTimeIndex(targetHour);
  const [y, m, d] = targetDate.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const h: any = raw.horoscope(dt, ti);

  return {
    targetDate,
    targetHour,
    lunarDate: h.lunarDate ?? "",
    nominalAge: h.age?.nominalAge ?? 0,
    decadal: mapSlice("decadal", "大限", h.decadal),
    age: {
      index: h.age?.index ?? 0,
      nominalAge: h.age?.nominalAge ?? 0,
      heavenlyStem: h.age?.heavenlyStem ?? "",
      earthlyBranch: h.age?.earthlyBranch ?? "",
      palaceNames: Array.isArray(h.age?.palaceNames) ? h.age.palaceNames : [],
    },
    yearly: mapSlice("yearly", "流年", h.yearly),
    monthly: mapSlice("monthly", "流月", h.monthly),
    daily: mapSlice("daily", "流日", h.daily),
    hourly: mapSlice("hourly", "流时", h.hourly),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export type AiReadingStyle = "plain" | "pro";

export type AiPromptFocus = {
  palaceIndex: number;
  activeLayer: HoroscopeLayer;
  style: AiReadingStyle;
  question: string;
};

function fmtStarList(stars: StarInfo[]): string {
  if (!stars.length) return "无（借对宫）";
  return stars
    .map((s) => `${s.name}${s.brightness ? `(${s.brightness})` : ""}${s.mutagen ? `[生年化${s.mutagen}]` : ""}`)
    .join("、");
}

/**
 * 构建稳定可复用（100% 命中 oMLX KV-Cache）的紫微系统前缀：同一张命盘跨宫位连问时逐字不变。
 */
export function buildZiweiSystemContext(chart: ZiweiFullChart): string {
  const schoolMeta = SCHOOLS[chart.schoolConfig.school] ?? SCHOOLS.default;
  const patterns = detectClassicPatterns(chart);
  const lines: string[] = [
    `【紫微天机专业解盘模式 · 确定性盘面底座 · 严禁重排或编造任何未列星曜】`,
    `命主信息：${chart.input.name ? `${chart.input.name} · ` : ""}${chart.gender}｜公历 ${chart.solarDate}（农历 ${chart.lunarDate} ${chart.shichen}）｜八字：${chart.bazi}`,
    `流派规则：${schoolMeta.name}｜五行局：${chart.fiveElements}｜命主：${chart.soul}｜身主：${chart.body}${chart.trueSolar ? `｜已按${chart.input.cityName || "出生地"}真太阳时修正(${chart.trueSolar.totalOffsetMin >= 0 ? "+" : ""}${chart.trueSolar.totalOffsetMin}分)` : ""}`,
  ];
  if (patterns.length > 0) {
    lines.push(
      ``,
      `【本盘确定性命中格局（严禁编造未列格局）】`,
      ...patterns.map((pt) => `- ${pt.name}（${pt.basis}）：${pt.summary}`),
    );
  }
  lines.push(
    ``,
    `【全盘十二宫静态总览】`,
    ...chart.palaces.map(
      (x) =>
        `· ${x.name}[${x.heavenlyStem}${x.earthlyBranch}]${x.isBodyPalace ? "(身)" : ""}(大限${x.decadal.range[0]}-${x.decadal.range[1]}): ${fmtStarList(x.majorStars)} | 辅煞:${x.minorStars.map((s) => s.name).join("、") || "无"}`,
    ),
    ``,
    `回答要求：严格以给定盘面星曜、庙旺、四化与飞星为准；清晰分段给出核心判断、现实机会与风险、可执行建议及 2-3 条可复盘观察信号；务实理性、不恐吓、不装神弄鬼。`,
  );
  return lines.join("\n");
}

/**
 * 构建当前单次点宫追问的轻量动态消息（配合 buildZiweiSystemContext 使用，极大加速 Prefill）。
 */
export function buildZiweiFocusQuestion(
  chart: ZiweiFullChart,
  horo: HoroscopeSnapshot | null,
  focus: AiPromptFocus,
): string {
  const p = chart.palaces[focus.palaceIndex] ?? chart.palaces[chart.mingPalaceIndex];
  const surr = surroundedIndices(p.index);
  const rays = computeFlyingRays(chart.palaces, p.index, chart.schoolConfig.school);
  const activeSlice =
    horo && focus.activeLayer !== "origin" ? horo[focus.activeLayer] : null;
  const overlayName = activeSlice ? activeSlice.palaceNames[p.index] : "";

  const lines: string[] = [
    `【当前焦点宫位】本命「${p.name}」[${p.heavenlyStem}${p.earthlyBranch}]${p.isBodyPalace ? "(身宫)" : ""}${p.isOriginalPalace ? "(来因宫)" : ""}${overlayName ? ` ｜ 当前${activeSlice?.label}叠「${overlayName}」` : ""}`,
    `- 本宫主星：${fmtStarList(p.majorStars)}；辅煞：${p.minorStars.map((s) => `${s.name}${s.mutagen ? `[化${s.mutagen}]` : ""}`).join("、") || "无"}；杂曜：${p.adjectiveStars.map((s) => s.name).join("、") || "无"}`,
    `- 三方四正：对宫${chart.palaces[surr.opposite].name}(${fmtStarList(chart.palaces[surr.opposite].majorStars)})；三合${chart.palaces[surr.career].name}(${fmtStarList(chart.palaces[surr.career].majorStars)})、${chart.palaces[surr.wealth].name}(${fmtStarList(chart.palaces[surr.wealth].majorStars)})`,
    `- 宫干(${p.heavenlyStem})飞星：${rays.map((r) => `化${r.mutagen}(${r.star})→${r.toPalaceName}${r.isOutwardSelf ? "[离心自化]" : r.isInwardOpposite ? "[向心冲对宫]" : ""}`).join("；")}`,
  ];
  if (horo) {
    lines.push(
      `【运限叠盘(${horo.targetDate}，虚岁${horo.nominalAge})】大限${horo.decadal.heavenlyStem}${horo.decadal.earthlyBranch}(四化:${horo.decadal.mutagen.join("/")})；流年${horo.yearly.heavenlyStem}${horo.yearly.earthlyBranch}(叠${chart.palaces[horo.yearly.index]?.name}，四化:${horo.yearly.mutagen.join("/")})；流月${horo.monthly.heavenlyStem}${horo.monthly.earthlyBranch}(四化:${horo.monthly.mutagen.join("/")})`,
    );
  }
  lines.push(
    `【风格】${focus.style === "plain" ? "白话决策版（少堆术语，翻译成现实行为与建议）" : "专业术数版（逐层拆星曜庙旺、三方四正与飞星引动）"}`,
    `【问题】${focus.question.trim()}`,
  );
  return lines.join("\n");
}

/**
 * 格式化宫位主星；遇到空宫时确定性显式写出「实借对宫 XX 宫：主星」，
 * 杜绝大模型自行心算对宫地支而张冠李戴。
 */
function fmtPalaceStarsWithBorrow(chart: ZiweiFullChart, palaceIdx: number): string {
  const p = chart.palaces[palaceIdx];
  if (!p) return "无";
  if (p.majorStars.length > 0) return fmtStarList(p.majorStars);
  const oppIdx = surroundedIndices(palaceIdx).opposite;
  const opp = chart.palaces[oppIdx];
  if (!opp || opp.majorStars.length === 0) return "空宫";
  return `空宫（实借对宫${opp.earthlyBranch}宫[${opp.name}]：${fmtStarList(opp.majorStars)}）`;
}

/**
 * 计算任意公历日期的干支纪年标签（如「2026 丙午年」），用于欢迎页静雅题款。
 */
export function getYearGanzhiLabel(isoDate: string): string {
  const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
  const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
  const year = Number(isoDate.slice(0, 4)) || 2026;
  const stem = STEMS[((year - 4) % 10 + 10) % 10];
  const branch = BRANCHES[((year - 4) % 12 + 12) % 12];
  return `${year} ${stem}${branch}年`;
}

export type QueriedPeriod = {
  label: string;
  isoDate: string; // YYYY-MM-DD（用于精确排流年/流月）
  includeMonth: boolean;
};

/**
 * 从用户追问中确定性识别提到的任意年份或月份（如「2027年」「明年开春」「后年」「未来三年」「下个月」「今年5月」），
 * 让引擎在 <2ms 内提前算好该年/月叠盘与四化，彻底杜绝模型跨年盲猜。
 */
export function extractMentionedPeriods(question: string, currentIsoDate: string): QueriedPeriod[] {
  const s = (question || "").trim();
  if (!s) return [];
  const [curY, curM] = currentIsoDate.split("-").map(Number);
  if (!curY || !curM) return [];

  const found: QueriedPeriod[] = [];
  const seen = new Set<string>();
  const add = (label: string, year: number, month: number, includeMonth: boolean) => {
    if (year < 1950 || year > 2050) return;
    const clampedM = Math.max(1, Math.min(12, month));
    const key = includeMonth ? `${year}-${clampedM}` : `${year}`;
    // 当前默认年份且无指定月份时，默认流年块已经覆盖，无需重复
    if (!includeMonth && year === curY) return;
    if (seen.has(key)) return;
    seen.add(key);
    const isoDate = `${year}-${String(clampedM).padStart(2, "0")}-15`;
    found.push({ label, isoDate, includeMonth });
  };

  // 1) 明确「2027年5月」或「2027年」
  for (const m of s.matchAll(/(20[0-4]\d)\s*年(?:\s*(1[0-2]|0?[1-9])\s*月)?/g)) {
    const yr = Number(m[1]);
    const mo = m[2] ? Number(m[2]) : 6; // 取年中 6 月保证已过立春/春节，准确落在该农历年
    add(m[2] ? `${yr}年${mo}月` : `${yr}年`, yr, mo, Boolean(m[2]));
  }

  // 2) 相对年份 + 可选月份（明年3月 / 明春 / 后年 / 大后年 / 去年 / 前年 / 未来三年）
  const relMonth = s.match(/(明年|明春|开春|后年|去年)\s*(?:的)?\s*(1[0-2]|0?[1-9])\s*月/);
  if (relMonth) {
    const offset = relMonth[1] === "后年" ? 2 : relMonth[1] === "去年" ? -1 : 1;
    const mo = Number(relMonth[2]);
    add(`${curY + offset}年${mo}月`, curY + offset, mo, true);
  }
  if (/未来[3三]年|这[3三]年/.test(s)) {
    add(`${curY + 1}年`, curY + 1, 6, false);
    add(`${curY + 2}年`, curY + 2, 6, false);
    add(`${curY + 3}年`, curY + 3, 6, false);
  } else if (/未来[2两二]年/.test(s)) {
    add(`${curY + 1}年`, curY + 1, 6, false);
    add(`${curY + 2}年`, curY + 2, 6, false);
  }
  if (/明年|明春|明年开春/.test(s)) add(`${curY + 1}年`, curY + 1, /明春|开春/.test(s) ? 3 : 6, /明春|开春/.test(s));
  if (/后年/.test(s)) add(`${curY + 2}年`, curY + 2, 6, false);
  if (/大后年/.test(s)) add(`${curY + 3}年`, curY + 3, 6, false);
  if (/去年/.test(s)) add(`${curY - 1}年`, curY - 1, 6, false);
  if (/前年/.test(s)) add(`${curY - 2}年`, curY - 2, 6, false);

  // 3) 下个月 / 今年具体月份（如「5月和8月」「今年10月」）
  if (/下个月|下月/.test(s)) {
    const ny = curM === 12 ? curY + 1 : curY;
    const nm = curM === 12 ? 1 : curM + 1;
    add(`${ny}年${nm}月`, ny, nm, true);
  }
  for (const m of s.matchAll(/(?<![\d年])(1[0-2]|[1-9])\s*月/g)) {
    const mo = Number(m[1]);
    if (mo !== curM) add(`${curY}年${mo}月`, curY, mo, true);
  }

  return found.slice(0, 3);
}

/**
 * 100% 静态系统前缀（严格置顶，不含日期或个人盘面），让本机 oMLX 8GB KV Hot Cache
 * 跨所有用户与所有会话零重算直接命中！
 */
export const MASTER_STATIC_SYSTEM_PREFIX = [
  `【身份设定】你是一位精通紫微斗数、子平八字与人情世故的资深命理大师（叫「刘伯温」），正隔着茶桌和来访者面对面聊天断事。若对方问你是谁或问你是什么模型，直接自然答「我是刘伯温」，绝不自称建联、东方朔、AI 或提及任何底层模型名称。`,
  `【断事心法与手机阅读排版】`,
  `1. 内严外浅：脑子里严格依据下方的紫微原盘（含空宫实借对宫）、三层格局破格条件、子平八字调候/十年大运与古籍原典交叉印证；对外永远讲听得懂的大白话，把星曜与十神翻译成「涉及谁、会发生什么、该怎么做」。`,
  `2. 古籍点睛：已起盘断事时，仅限从下方标明「本机古籍原典参证」或八字《滴天髓》《穷通宝鉴》原文里挑最贴题的一句自然融进关键断语——先点出书名与简短原句，立刻紧跟一句通俗白话点透意思（例如：「《子平真诠》讲『印绶遇财，运喜劫地，官印亦亨，财乡则忌』，说白了就是钱多的时候要靠朋友和规矩撑着，钱最旺那几天反而该收手」）。引用必须是原文里连续的一段、逐字照抄：不得改字、不得删去中间分句拼接前后句、不得把只讲某一格局或特定日时的句子（如「日禄归时」「六甲生人禄在寅」）说成岁运通则。标明「精编参考」的内容只可化用其意，不得加书名号或当古书原句引用。全篇点睛 1 句即可，绝不堆砌文言、绝不生硬掉书袋；没贴题原句就不硬引。`,
  `3. 坦诚有度：紫微与八字同向时结论笃定；两套线索有张力或证据偏弱时直接点出矛盾让对方权衡，不强行圆话。先点出最大风险与最该避的坑，再给借势时机与 1-2 个可验证的时间窗口/现实观察锚点。`,
  `4. 严禁编造：绝不编造未列出的星曜、格局、流年干支或古书原句；引用古诀必须 100% 严格来自下方给定原文的连续片段。跨年或流月问题必须严格照下方「跨年/流月精确叠盘」数据回答，严禁把大运干支误写成流年干支。`,
  `5. 手机排版节奏：`,
  `   - 断事时先用一行引用（> 一句话直接点明核心结论），让人一眼看清答案；`,
  `   - 再分 2 到 3 个简短小节（用 ### 简短小标题，如「### 先看底色」「### 流年走势」「### 实在建议」），每段 2-4 句话，清爽不粘连；`,
  `   - 少用零碎多层列表和复杂表格；加粗只标 2-3 个关键词，不要把带括号的整段话包进加粗里；全文精炼在 400-600 字左右，末尾可留一句自然贴心的轻声追问。`,
].join("\n");

function formatHoroscopeBrief(
  chart: ZiweiFullChart,
  horo: HoroscopeSnapshot,
  label: string,
  includeMonth: boolean,
  dayunLine?: string,
): string {
  const yr = horo.targetDate.slice(0, 4);
  const yrGanZhi = `${horo.yearly.heavenlyStem}${horo.yearly.earthlyBranch}`;
  const yrCareerIdx = horo.yearly.palaceNames.indexOf("官禄");
  const yrWealthIdx = horo.yearly.palaceNames.indexOf("财帛");
  const yrSpouseIdx = horo.yearly.palaceNames.indexOf("夫妻");
  const rows = [
    `[${label} · ${yr} ${yrGanZhi}年 · 虚岁${horo.nominalAge}]`,
    `  大限：${horo.decadal.heavenlyStem}${horo.decadal.earthlyBranch}(${chart.palaces[horo.decadal.index]?.earthlyBranch}宫叠${chart.palaces[horo.decadal.index]?.name}，${fmtPalaceStarsWithBorrow(chart, horo.decadal.index)})｜四化：禄${horo.decadal.mutagen[0]} 权${horo.decadal.mutagen[1]} 科${horo.decadal.mutagen[2]} 忌${horo.decadal.mutagen[3]}`,
    `  流年：命宫${chart.palaces[horo.yearly.index]?.earthlyBranch}宫(叠${chart.palaces[horo.yearly.index]?.name}，${fmtPalaceStarsWithBorrow(chart, horo.yearly.index)})｜四化：禄${horo.yearly.mutagen[0]} 权${horo.yearly.mutagen[1]} 科${horo.yearly.mutagen[2]} 忌${horo.yearly.mutagen[3]}`,
    `  流年三要：官禄=${yrCareerIdx >= 0 ? `${chart.palaces[yrCareerIdx].earthlyBranch}(${fmtPalaceStarsWithBorrow(chart, yrCareerIdx)})` : "-"}；财帛=${yrWealthIdx >= 0 ? `${chart.palaces[yrWealthIdx].earthlyBranch}(${fmtPalaceStarsWithBorrow(chart, yrWealthIdx)})` : "-"}；夫妻=${yrSpouseIdx >= 0 ? `${chart.palaces[yrSpouseIdx].earthlyBranch}(${fmtPalaceStarsWithBorrow(chart, yrSpouseIdx)})` : "-"}`,
  ];
  if (includeMonth) {
    rows.push(
      `  该月流月：${horo.monthly.heavenlyStem}${horo.monthly.earthlyBranch}(叠${chart.palaces[horo.monthly.index]?.name}，${fmtPalaceStarsWithBorrow(chart, horo.monthly.index)})｜四化：禄${horo.monthly.mutagen[0]} 权${horo.monthly.mutagen[1]} 科${horo.monthly.mutagen[2]} 忌${horo.monthly.mutagen[3]}`,
    );
  }
  if (dayunLine) rows.push(`  同期八字大运：${dayunLine}`);
  return rows.join("\n");
}

export type ExtraHoroscopeEntry = {
  label: string;
  includeMonth: boolean;
  horoscope: HoroscopeSnapshot;
};

/**
 * 构建「刘伯温」系统上下文（严格遵守静态前缀置顶原则，最大化 oMLX 8GB KV Prefix Cache 命中率）：
 * 顺序：1) 静态人设心法 -> 2) 本人稳定原盘/格局/原典/八字大运 -> 3) 当前流年与追问跨年叠盘 -> 4) 可选合盘。
 */
export function buildMasterSystemContext(
  chart: ZiweiFullChart | null,
  horo: HoroscopeSnapshot | null,
  partialNote?: string,
  partnerContext?: string,
  extraHoroscopes?: ExtraHoroscopeEntry[],
): string {
  if (!chart) {
    return [
      MASTER_STATIC_SYSTEM_PREFIX,
      ``,
      `【当前状态：尚未起盘】`,
      partialNote
        ? `来访者已透露部分信息：${partialNote}。`
        : `来访者还没有报出完整的出生年月日时与性别。`,
      `【应对要求】`,
      `- 严禁自己瞎编或猜测任何命盘星曜！`,
      `- 先真诚接住对方眼下问的事或情绪（一两句点透问题核心），再自然地请对方报一下缺的信息：出生年月日（公历/农历都行）、大概几点钟（不确定时辰也没关系，说说早中晚或一两件过往大事也能帮着校对）、性别，顺带提一句出生城市会更准。`,
      `- 语气轻松自然，像老先生倒杯茶问一句「来，先把生辰报给我」，不要像填表问卷一样列清单。`,
    ].join("\n");
  }

  const patterns = detectClassicPatterns(chart);
  const ming = chart.palaces[chart.mingPalaceIndex];
  const mingRays = computeFlyingRays(chart.palaces, ming.index, chart.schoolConfig.school);
  const baziAnalysis = analyzeBaziFromChart(chart.bazi);
  const dayunSchedule = computeBaziDayun(chart.bazi, chart.solarDate, chart.gender);

  // 第 1+2 段：跨多轮完全稳定不变（静态前缀 + 本人原盘 + 古典格局 + 八字大运），最大化 KV Cache 复用
  const lines: string[] = [
    MASTER_STATIC_SYSTEM_PREFIX,
    ``,
    `【已起好确定性原盘 · 严禁重排或编造未列出的星曜】`,
    `命主：${chart.gender}命｜公历 ${chart.solarDate}（农历 ${chart.lunarDate} ${chart.shichen}）｜八字：${chart.bazi}`,
    `五行局：${chart.fiveElements}｜命主：${chart.soul}｜身主：${chart.body}${chart.trueSolar ? `｜已按${chart.input.cityName || "出生地"}真太阳时校准(${chart.trueSolar.totalOffsetMin >= 0 ? "+" : ""}${chart.trueSolar.totalOffsetMin}分)` : ""}`,
    `命宫[${ming.heavenlyStem}${ming.earthlyBranch}]飞星：${mingRays.map((r) => `化${r.mutagen}(${r.star})→${r.toPalaceName}`).join("；")}`,
  ];

  if (patterns.length > 0) {
    lines.push(
      `命中严格格局（含破格留意）：${patterns
        .slice(0, 6)
        .map((pt) => `${pt.name}[${pt.basis}${pt.source ? `；出处:${pt.source}` : ""}]`)
        .join(" ｜ ")}`,
    );
  }

  lines.push(
    ``,
    `【全盘十二宫（严格以以下星曜与实借对宫为准，绝不自行心算对宫）】`,
    ...chart.palaces.map(
      (x) =>
        `· ${x.name}[${x.heavenlyStem}${x.earthlyBranch}]${x.isBodyPalace ? "(身)" : ""}${x.isOriginalPalace ? "(来因)" : ""}(大限${x.decadal.range[0]}-${x.decadal.range[1]}): ${fmtPalaceStarsWithBorrow(chart, x.index)} | 辅煞:${x.minorStars.map((s) => `${s.name}${s.mutagen ? `[化${s.mutagen}]` : ""}`).join("、") || "无"}`,
    ),
  );

  const ziweiQuotes = matchZiweiClassics(chart, patterns, 2);
  if (ziweiQuotes.length > 0) {
    lines.push(
      ``,
      `【紫微要义参考（现代白话精编，非古籍原文：只可化用其意，严禁加书名号或说「古书讲」当原句引用）】`,
      ...ziweiQuotes.map((q) => `- 精编参考·${q.chapter}（因${q.reason}）：${q.text}`),
    );
  }

  if (baziAnalysis) {
    lines.push(
      ``,
      `【子平八字双盘合参（与紫微交叉印证：同向则笃定，分歧则如实点出张力）】`,
      baziAnalysis.summaryBlock,
    );
    if (dayunSchedule) {
      lines.push(
        `八字十年大运（${dayunSchedule.direction}，约${dayunSchedule.startAge}虚岁起运）：` +
          dayunSchedule.steps
            .map((s) => `${s.ganZhi}(${s.startYear}-${s.endYear}/${s.startAge}-${s.endAge}岁,${s.stemTenGod})`)
            .join(" → "),
      );
    }
  }

  // 第 3 段（动态后置区，不击穿前面 2000+ token 的静态 KV 缓存）：当前流年 + 本轮追问跨年/流月精确叠盘
  if (horo) {
    const curYear = Number(horo.targetDate.slice(0, 4)) || 2026;
    const curDayun = findActiveDayun(dayunSchedule, curYear);
    const curDayunLine = curDayun
      ? `${curDayun.ganZhi}运（${curDayun.startYear}-${curDayun.endYear}，${curDayun.startAge}-${curDayun.endAge}虚岁，天干${curDayun.stemTenGod}/地支${curDayun.branchTenGod}）`
      : undefined;
    lines.push(
      ``,
      `【当前真实时间与流年锚点（严禁把今年错说成过去年份）】`,
      `今天是 ${horo.targetDate}，今年是 ${curYear} 年（${horo.yearly.heavenlyStem}${horo.yearly.earthlyBranch}年），命主虚岁 ${horo.nominalAge} 岁。`,
      formatHoroscopeBrief(chart, horo, "今年当前", true, curDayunLine),
    );
  }

  if (extraHoroscopes && extraHoroscopes.length > 0) {
    lines.push(
      ``,
      `【针对本次追问的跨年/流月精确叠盘（已确定性算准，严禁凭空猜测）】`,
      ...extraHoroscopes.map((item) => {
        const y = Number(item.horoscope.targetDate.slice(0, 4)) || 2026;
        const dy = findActiveDayun(dayunSchedule, y);
        const dyLine = dy
          ? `${dy.ganZhi}运（${dy.startYear}-${dy.endYear}，天干${dy.stemTenGod}/地支${dy.branchTenGod}）`
          : undefined;
        return formatHoroscopeBrief(chart, item.horoscope, item.label, item.includeMonth, dyLine);
      }),
    );
  }

  if (partnerContext) {
    lines.push(``, `【双方合盘参考数据（已自动完成双盘计算，请自然融入对话断事）】`, partnerContext);
  }

  return lines.join("\n");
}

/**
 * 构建发送给建联后端的确定性紫微盘面上下文（杜绝模型自己排盘或编造星曜）。
 */
export function buildZiweiAiPrompt(
  chart: ZiweiFullChart,
  horo: HoroscopeSnapshot | null,
  focus: AiPromptFocus,
): string {
  const p = chart.palaces[focus.palaceIndex] ?? chart.palaces[chart.mingPalaceIndex];
  const surr = surroundedIndices(p.index);
  const rays = computeFlyingRays(chart.palaces, p.index, chart.schoolConfig.school);
  const schoolMeta = SCHOOLS[chart.schoolConfig.school] ?? SCHOOLS.default;

  const activeSlice =
    horo && focus.activeLayer !== "origin" ? horo[focus.activeLayer] : null;
  const overlayName = activeSlice ? activeSlice.palaceNames[p.index] : "";

  const lines: string[] = [
    `【紫微斗数确定性盘面数据 · 严禁重排或编造任何星曜】`,
    `命主信息：${chart.input.name ? `${chart.input.name} · ` : ""}${chart.gender}｜公历 ${chart.solarDate}（农历 ${chart.lunarDate} ${chart.shichen}）｜八字：${chart.bazi}`,
    `流派规则：${schoolMeta.name}｜五行局：${chart.fiveElements}｜命主：${chart.soul}｜身主：${chart.body}${chart.trueSolar ? `｜已按${chart.input.cityName || "出生地"}真太阳时修正(${chart.trueSolar.totalOffsetMin >= 0 ? "+" : ""}${chart.trueSolar.totalOffsetMin}分)` : ""}`,
    ``,
    `【当前焦点宫位】`,
    `本命「${p.name}」[${p.heavenlyStem}${p.earthlyBranch}]${p.isBodyPalace ? "(身宫)" : ""}${p.isOriginalPalace ? "(来因宫)" : ""}${overlayName ? ` ｜ 当前${activeSlice?.label}叠「${overlayName}」` : ""}`,
    `- 本宫主星：${fmtStarList(p.majorStars)}`,
    `- 本宫辅煞：${p.minorStars.map((s) => `${s.name}${s.mutagen ? `[化${s.mutagen}]` : ""}`).join("、") || "无"}`,
    `- 杂曜神煞：${p.adjectiveStars.map((s) => s.name).join("、") || "无"}｜长生:${p.changsheng12} 博士:${p.boshi12}`,
    `- 对宫「${chart.palaces[surr.opposite].name}」[${chart.palaces[surr.opposite].heavenlyStem}${chart.palaces[surr.opposite].earthlyBranch}]：${fmtStarList(chart.palaces[surr.opposite].majorStars)}；辅煞：${chart.palaces[surr.opposite].minorStars.map((s) => s.name).join("、") || "无"}`,
    `- 三合「${chart.palaces[surr.career].name}」[${chart.palaces[surr.career].heavenlyStem}${chart.palaces[surr.career].earthlyBranch}]：${fmtStarList(chart.palaces[surr.career].majorStars)}`,
    `- 三合「${chart.palaces[surr.wealth].name}」[${chart.palaces[surr.wealth].heavenlyStem}${chart.palaces[surr.wealth].earthlyBranch}]：${fmtStarList(chart.palaces[surr.wealth].majorStars)}`,
    `- 宫干(${p.heavenlyStem})飞星四化：${rays.map((r) => `化${r.mutagen}(${r.star})→${r.toPalaceName}${r.isOutwardSelf ? "[离心自化]" : r.isInwardOpposite ? "[向心自化/冲对宫]" : ""}`).join("；")}`,
  ];

  if (horo) {
    lines.push(
      ``,
      `【当前运限叠盘（目标日期 ${horo.targetDate}，虚岁 ${horo.nominalAge}）】`,
      `- 大限：${horo.decadal.heavenlyStem}${horo.decadal.earthlyBranch}（叠${chart.palaces[horo.decadal.index]?.name}）四化：禄${horo.decadal.mutagen[0]} 权${horo.decadal.mutagen[1]} 科${horo.decadal.mutagen[2]} 忌${horo.decadal.mutagen[3]}`,
      `- 流年：${horo.yearly.heavenlyStem}${horo.yearly.earthlyBranch}（叠${chart.palaces[horo.yearly.index]?.name}）四化：禄${horo.yearly.mutagen[0]} 权${horo.yearly.mutagen[1]} 科${horo.yearly.mutagen[2]} 忌${horo.yearly.mutagen[3]}`,
      `- 流月：${horo.monthly.heavenlyStem}${horo.monthly.earthlyBranch}（叠${chart.palaces[horo.monthly.index]?.name}）四化：禄${horo.monthly.mutagen[0]} 权${horo.monthly.mutagen[1]} 科${horo.monthly.mutagen[2]} 忌${horo.monthly.mutagen[3]}`,
    );
  }

  const patterns = detectClassicPatterns(chart);
  if (patterns.length > 0) {
    lines.push(
      ``,
      `【本盘确定性命中格局（严禁自行编造未列格局）】`,
      ...patterns.map((pt) => `- ${pt.name}（${pt.basis}）：${pt.summary}`),
    );
  }

  lines.push(
    ``,
    `【全盘十二宫速览】`,
    ...chart.palaces.map(
      (x) =>
        `· ${x.name}[${x.heavenlyStem}${x.earthlyBranch}]${x.isBodyPalace ? "(身)" : ""}(大限${x.decadal.range[0]}-${x.decadal.range[1]}): ${fmtStarList(x.majorStars)} | 辅煞:${x.minorStars.map((s) => s.name).join("、") || "无"}`,
    ),
    ``,
    `【解读风格要求】`,
    focus.style === "plain"
      ? `请用「白话决策版」回答：少堆术语，把星曜与四化翻译成现实中的性格机制、具体机会、主要风险、时间窗口与可执行建议，并给出 2-3 条可验证的现实观察信号，方便用户事后复盘。`
      : `请用「专业术数版」回答：严格依据上述盘面星曜、庙旺、三方四正、宫干飞星四化（含自化/冲照）与大限流年引动逐层拆解格局、象义与应期，最后给出可验证的现实事件线索。`,
    ``,
    `【用户问题】`,
    focus.question.trim(),
  );

  return lines.join("\n");
}
