// 过往大事定盘反推引擎（确定性多时辰校验）：
// 用户输入 2-5 件已发生的真实人生节点（年份 + 事件类别），系统离线排完候选时辰的命盘与流年叠盘，
// 依据紫微斗数经典应期规则（流年四化/叠宫/流曜/三方四正引动）逐条透明打分并展示命中依据。
import {
  computeFlyingRays,
  computeFullHoroscope,
  computeFullZiwei,
  surroundedIndices,
  timeIndexLabel,
  type ZiweiFullChart,
  type ZiweiProfileInput,
} from "./engine";
import { SCHOOLS } from "./schools";

export type LifeEventCategory =
  | "career" // 升职/换工作/创业/事业转折
  | "wealth" // 大笔进财/投资收益/买房资产变动
  | "loss" // 破财/亏损/资金紧张
  | "love" // 恋爱/结婚/桃花/重要感情进展
  | "breakup" // 分手/离婚/感情重大波折
  | "study" // 升学/考证/出国深造/功名
  | "move" // 搬家/换城市/远行/出国
  | "health"; // 身体大病/手术/意外伤灾

export type LifeEventItem = {
  id: string;
  year: number;
  category: LifeEventCategory;
  note?: string;
};

export type CategoryMeta = {
  id: LifeEventCategory;
  label: string;
  targetPalaces: string[]; // 该类事件核心对应宫位
  polarity: "positive" | "negative" | "change";
  keyStars: string[]; // 相关特征星曜
};

export const LIFE_EVENT_CATEGORIES: CategoryMeta[] = [
  {
    id: "career",
    label: "事业变动 / 升迁 / 创业",
    targetPalaces: ["官禄", "命宫"],
    polarity: "change",
    keyStars: ["紫微", "太阳", "武曲", "天相", "天马", "左辅", "右弼", "流马", "运马"],
  },
  {
    id: "wealth",
    label: "进财 / 涨薪 / 置业",
    targetPalaces: ["财帛", "田宅", "福德"],
    polarity: "positive",
    keyStars: ["武曲", "太阴", "天府", "禄存", "流禄", "运禄", "贪狼"],
  },
  {
    id: "loss",
    label: "破财 / 亏损 / 财务压力",
    targetPalaces: ["财帛", "田宅", "兄弟"],
    polarity: "negative",
    keyStars: ["地空", "地劫", "擎羊", "陀罗", "火星", "铃星", "流羊", "流陀", "破军"],
  },
  {
    id: "love",
    label: "恋爱 / 结婚 / 正缘桃花",
    targetPalaces: ["夫妻", "子女", "福德"],
    polarity: "positive",
    keyStars: ["红鸾", "天喜", "咸池", "天姚", "贪狼", "廉贞", "流鸾", "流喜", "运鸾", "运喜"],
  },
  {
    id: "breakup",
    label: "分手 / 离婚 / 感情波折",
    targetPalaces: ["夫妻", "福德", "迁移"],
    polarity: "negative",
    keyStars: ["擎羊", "陀罗", "火星", "铃星", "地空", "地劫", "孤辰", "寡宿", "流羊", "流陀"],
  },
  {
    id: "study",
    label: "升学 / 考证 / 功名突破",
    targetPalaces: ["官禄", "父母", "命宫"],
    polarity: "positive",
    keyStars: ["文昌", "文曲", "天魁", "天钺", "流昌", "流曲", "流魁", "流钺", "天机"],
  },
  {
    id: "move",
    label: "搬家 / 换城市 / 远行出国",
    targetPalaces: ["迁移", "田宅"],
    polarity: "change",
    keyStars: ["天马", "流马", "运马", "破军", "七杀", "天机"],
  },
  {
    id: "health",
    label: "健康波动 / 手术 / 意外",
    targetPalaces: ["疾厄", "迁移", "命宫"],
    polarity: "negative",
    keyStars: ["擎羊", "陀罗", "火星", "铃星", "天刑", "白虎", "流羊", "流陀", "廉贞", "七杀"],
  },
];

export const CATEGORY_MAP: Record<LifeEventCategory, CategoryMeta> = Object.fromEntries(
  LIFE_EVENT_CATEGORIES.map((c) => [c.id, c]),
) as Record<LifeEventCategory, CategoryMeta>;

// 13 个标准时辰代表小时（0=早子00:30, 1=丑02:00 ... 11=亥22:00, 12=晚子23:30）
export const SHICHEN_CANDIDATES: Array<{
  timeIndex: number;
  hour: number;
  minute: number;
  label: string;
  range: string;
}> = [
  { timeIndex: 0, hour: 0, minute: 30, label: "早子时", range: "00:00-01:00" },
  { timeIndex: 1, hour: 2, minute: 0, label: "丑时", range: "01:00-03:00" },
  { timeIndex: 2, hour: 4, minute: 0, label: "寅时", range: "03:00-05:00" },
  { timeIndex: 3, hour: 6, minute: 0, label: "卯时", range: "05:00-07:00" },
  { timeIndex: 4, hour: 8, minute: 0, label: "辰时", range: "07:00-09:00" },
  { timeIndex: 5, hour: 10, minute: 0, label: "巳时", range: "09:00-11:00" },
  { timeIndex: 6, hour: 12, minute: 0, label: "午时", range: "11:00-13:00" },
  { timeIndex: 7, hour: 14, minute: 0, label: "未时", range: "13:00-15:00" },
  { timeIndex: 8, hour: 16, minute: 0, label: "申时", range: "15:00-17:00" },
  { timeIndex: 9, hour: 18, minute: 0, label: "酉时", range: "17:00-19:00" },
  { timeIndex: 10, hour: 20, minute: 0, label: "戌时", range: "19:00-21:00" },
  { timeIndex: 11, hour: 22, minute: 0, label: "亥时", range: "21:00-23:00" },
  { timeIndex: 12, hour: 23, minute: 30, label: "晚子时", range: "23:00-24:00" },
];

export type EventHitDetail = {
  eventId: string;
  year: number;
  category: LifeEventCategory;
  score: number;
  reasons: string[];
};

export type RectificationCandidate = {
  timeIndex: number;
  hour: number;
  minute: number;
  label: string;
  range: string;
  mingPalaceSummary: string;
  fiveElements: string;
  totalScore: number;
  hits: EventHitDetail[];
  chart: ZiweiFullChart;
};

function evaluateEventOnChart(
  input: ZiweiProfileInput,
  chart: ZiweiFullChart,
  ev: LifeEventItem,
): EventHitDetail {
  const meta = CATEGORY_MAP[ev.category];
  const reasons: string[] = [];
  let score = 0;

  const horo = computeFullHoroscope(input, `${ev.year}-06-15`, 12);
  const yearly = horo.yearly;
  const decadal = horo.decadal;

  // 1. 流年命宫是否直接落入该事件的核心本命宫位或其对宫
  const yearlyMingOrigin = chart.palaces[yearly.index];
  const yearlyMingOpp = chart.palaces[(yearly.index + 6) % 12];
  if (yearlyMingOrigin && meta.targetPalaces.includes(yearlyMingOrigin.name)) {
    score += 22;
    reasons.push(`${ev.year}流年命宫直叠本命「${yearlyMingOrigin.name}」`);
  } else if (yearlyMingOpp && meta.targetPalaces.includes(yearlyMingOpp.name)) {
    score += 12;
    reasons.push(`${ev.year}流年命宫冲照本命「${yearlyMingOpp.name}」`);
  }

  // 2. 流年四化（禄权科忌）是否引动核心目标宫位或三方四正
  const yearlyRays = computeFlyingRays(
    chart.palaces,
    yearly.index,
    chart.schoolConfig.school,
    yearly.heavenlyStem,
  );
  const decadalRays = computeFlyingRays(
    chart.palaces,
    decadal.index,
    chart.schoolConfig.school,
    decadal.heavenlyStem,
  );

  const primaryPalace = chart.palaces.find((p) => p.name === meta.targetPalaces[0]);
  const primarySurr = primaryPalace ? surroundedIndices(primaryPalace.index) : null;
  const targetIndices = new Set<number>(
    chart.palaces.filter((p) => meta.targetPalaces.includes(p.name)).map((p) => p.index),
  );
  if (primarySurr) targetIndices.add(primarySurr.opposite);

  const checkMutagens = (rays: typeof yearlyRays, prefix: string, weight: number) => {
    for (const r of rays) {
      if (!targetIndices.has(r.toIndex)) continue;
      const isPositiveHit = meta.polarity === "positive" && (r.mutagen === "禄" || r.mutagen === "科" || r.mutagen === "权");
      const isNegativeHit = meta.polarity === "negative" && r.mutagen === "忌";
      const isChangeHit = meta.polarity === "change" && (r.mutagen === "禄" || r.mutagen === "权" || r.mutagen === "忌");
      if (isPositiveHit || isNegativeHit || isChangeHit) {
        score += weight;
        const pName = chart.palaces[r.toIndex]?.name ?? "";
        reasons.push(`${prefix}化${r.mutagen}(${r.star})入「${pName}」`);
      }
    }
  };

  checkMutagens(yearlyRays, "流年", 18);
  checkMutagens(decadalRays, "大限", 10);

  // 3. 流年流曜 + 原宫特征星是否落在核心目标宫位
  if (primaryPalace) {
    const flowInPrimary = (yearly.starsByPalace[primaryPalace.index] ?? []).map((s) => s.name);
    const originInPrimary = [
      ...primaryPalace.majorStars.map((s) => s.name),
      ...primaryPalace.minorStars.map((s) => s.name),
      ...primaryPalace.adjectiveStars.map((s) => s.name),
    ];
    const matchedFlow = flowInPrimary.filter((name) => meta.keyStars.includes(name));
    const matchedOrigin = originInPrimary.filter((name) => meta.keyStars.includes(name));
    if (matchedFlow.length > 0) {
      score += 14;
      reasons.push(`流曜「${matchedFlow.join("、")}」入「${primaryPalace.name}」`);
    }
    if (matchedOrigin.length > 0) {
      score += 6;
      reasons.push(`本命「${primaryPalace.name}」带「${matchedOrigin.slice(0, 2).join("、")}」`);
    }
  }

  // 4. 流年对应宫（如流年夫妻/流年财帛/流年官禄）叠入本命命宫或迁移
  const yearlyTargetIdx = yearly.palaceNames.findIndex((n) => meta.targetPalaces.includes(n));
  if (yearlyTargetIdx >= 0) {
    const originHere = chart.palaces[yearlyTargetIdx];
    if (originHere && (originHere.name === "命宫" || originHere.name === "迁移")) {
      score += 10;
      reasons.push(`流年「${yearly.palaceNames[yearlyTargetIdx]}」叠本命「${originHere.name}」`);
    }
  }

  return {
    eventId: ev.id,
    year: ev.year,
    category: ev.category,
    score,
    reasons: reasons.slice(0, 4),
  };
}

/**
 * 对指定候选时辰范围（默认全部 13 时辰，或当前时辰前后 ±2 个时辰）执行确定性定盘反推并按分值降序排列。
 */
export function runRectification(
  baseInput: ZiweiProfileInput,
  events: LifeEventItem[],
  candidateTimeIndices?: number[],
): RectificationCandidate[] {
  const validEvents = events.filter((e) => e.year >= 1900 && e.year <= 2100);
  const list = candidateTimeIndices?.length
    ? SHICHEN_CANDIDATES.filter((c) => candidateTimeIndices.includes(c.timeIndex))
    : SHICHEN_CANDIDATES;

  const results: RectificationCandidate[] = list.map((cand) => {
    const candInput: ZiweiProfileInput = {
      ...baseInput,
      hour: cand.hour,
      minute: cand.minute,
      // 定盘时直接按候选真太阳时辰检验，避免经度再把时辰推走造成重复
      useTrueSolarTime: false,
    };
    const chart = computeFullZiwei(candInput);
    const ming = chart.palaces[chart.mingPalaceIndex];
    const mingStars = ming?.majorStars.map((s) => s.name).join("、") || "空宫(借对宫)";
    const hits = validEvents.map((ev) => evaluateEventOnChart(candInput, chart, ev));
    const totalScore = hits.reduce((sum, h) => sum + h.score, 0);

    return {
      timeIndex: cand.timeIndex,
      hour: cand.hour,
      minute: cand.minute,
      label: timeIndexLabel(cand.timeIndex),
      range: cand.range,
      mingPalaceSummary: `${ming?.heavenlyStem ?? ""}${ming?.earthlyBranch ?? ""} · ${mingStars}`,
      fiveElements: chart.fiveElements,
      totalScore,
      hits,
      chart,
    };
  });

  return results.sort((a, b) => b.totalScore - a.totalScore || a.timeIndex - b.timeIndex);
}

/**
 * 构建发送给本机 AI 的定盘深度复核提示词（带入前 3 名候选时辰的确定性命盘与命中证据）。
 */
export function buildRectificationAiPrompt(
  baseInput: ZiweiProfileInput,
  events: LifeEventItem[],
  topCandidates: RectificationCandidate[],
): string {
  const schoolName = SCHOOLS[baseInput.schoolConfig?.school ?? "default"]?.name ?? "三合通用";
  const lines = [
    `【紫微斗数过往大事定盘复核 · 严格基于系统排出的候选盘数据】`,
    `生辰基准：${baseInput.calendar === "lunar" ? "农历" : "公历"} ${baseInput.date}｜${baseInput.gender}｜流派：${schoolName}`,
    ``,
    `【用户提供的真实过往事件】`,
    ...events.map(
      (e, i) =>
        `${i + 1}. ${e.year}年 · ${CATEGORY_MAP[e.category]?.label ?? e.category}${e.note ? `（${e.note}）` : ""}`,
    ),
    ``,
    `【系统确定性筛选出的前 ${topCandidates.length} 名候选时辰】`,
    ...topCandidates.map((c, idx) => {
      const hitText = c.hits
        .map((h) => `${h.year}年(${h.score}分): ${h.reasons.join("；") || "无明显直接引动"}`)
        .join(" | ");
      return `候选 ${idx + 1}：${c.label}(${c.range})｜得分 ${c.totalScore}｜${c.fiveElements}｜命宫 ${c.mingPalaceSummary}\n   命中明细：${hitText}`;
    }),
    ``,
    `请用务实、客观的口吻：`,
    `1. 对比这 ${topCandidates.length} 个候选时辰在性格底色与过往事件应期上的吻合度；`,
    `2. 给出 3 个能一锤定音区分它们的「反问校对问题」（如外貌/性格特征、原生家庭或某年具体事件），帮用户自己最终拍板真时辰。`,
  ];
  return lines.join("\n");
}
