// 紫微斗数双盘合盘引擎（Synastry）：
// 确定性计算双向飞星四化入宫（A 宫干飞化落 B 盘何宫、B 宫干飞化落 A 盘何宫）+ 地支宫位叠合对照。
import {
  MUTAGEN_ORDER,
  SCHOOLS,
  mutagenTableForSchool,
  type HeavenlyStem,
  type MutagenType,
} from "./schools";
import type { PalaceDetail, ZiweiFullChart } from "./engine";

export type SynastryRelation = "couple" | "partner" | "family" | "colleague";

export const SYNASTRY_RELATIONS: Array<{ id: SynastryRelation; label: string; focusPalaces: string[] }> = [
  { id: "couple", label: "伴侣 / 感情合盘", focusPalaces: ["命宫", "夫妻", "福德", "子女"] },
  { id: "partner", label: "商业合伙 / 创业合盘", focusPalaces: ["命宫", "财帛", "官禄", "仆役"] },
  { id: "family", label: "亲子 / 家人关系", focusPalaces: ["命宫", "父母", "子女", "田宅"] },
  { id: "colleague", label: "上下级 / 职场搭档", focusPalaces: ["命宫", "官禄", "仆役", "迁移"] },
];

export type CrossFlyingHit = {
  fromOwner: "A" | "B";
  fromPalaceName: string;
  fromStem: HeavenlyStem;
  mutagen: MutagenType;
  star: string;
  toOwner: "A" | "B";
  toPalaceIndex: number;
  toPalaceName: string;
};

export type PalaceOverlayPair = {
  branch: string;
  palaceIndex: number;
  aPalaceName: string;
  aStars: string;
  bPalaceName: string;
  bStars: string;
  highlight: boolean;
};

export type SynastryReport = {
  relation: SynastryRelation;
  aName: string;
  bName: string;
  aToB: CrossFlyingHit[]; // A 盘关键宫位天干飞四化落入 B 盘
  bToA: CrossFlyingHit[]; // B 盘关键宫位天干飞四化落入 A 盘
  overlays: PalaceOverlayPair[]; // 12 地支同位叠盘对照
  aMingInB: string; // A 的命宫落入 B 的哪一宫
  bMingInA: string; // B 的命宫落入 A 的哪一宫
  summaryTags: string[];
};

function findStarInPalaces(palaces: PalaceDetail[], star: string): PalaceDetail | undefined {
  return palaces.find(
    (p) =>
      p.majorStars.some((s) => s.name === star) ||
      p.minorStars.some((s) => s.name === star),
  );
}

function crossFlyFromPalace(
  sourceChart: ZiweiFullChart,
  targetChart: ZiweiFullChart,
  fromOwner: "A" | "B",
  palaceName: string,
): CrossFlyingHit[] {
  const fromPalace = sourceChart.palaces.find((p) => p.name === palaceName);
  if (!fromPalace) return [];
  const table = mutagenTableForSchool(sourceChart.schoolConfig.school);
  const stars = table[fromPalace.heavenlyStem];
  if (!stars) return [];

  const toOwner: "A" | "B" = fromOwner === "A" ? "B" : "A";
  const hits: CrossFlyingHit[] = [];
  stars.forEach((star, idx) => {
    const dest = findStarInPalaces(targetChart.palaces, star);
    if (!dest) return;
    hits.push({
      fromOwner,
      fromPalaceName: fromPalace.name,
      fromStem: fromPalace.heavenlyStem,
      mutagen: MUTAGEN_ORDER[idx],
      star,
      toOwner,
      toPalaceIndex: dest.index,
      toPalaceName: dest.name,
    });
  });
  return hits;
}

export function computeSynastry(
  chartA: ZiweiFullChart,
  chartB: ZiweiFullChart,
  relation: SynastryRelation = "couple",
): SynastryReport {
  const relMeta = SYNASTRY_RELATIONS.find((r) => r.id === relation) ?? SYNASTRY_RELATIONS[0];
  const aName = chartA.input.name || "命盘 A";
  const bName = chartB.input.name || "命盘 B";

  // 重点计算「命宫」与该关系核心宫位（如夫妻/财帛）的双向飞星
  const keyFromPalaces = relMeta.focusPalaces.slice(0, 2);
  const aToB = keyFromPalaces.flatMap((pn) => crossFlyFromPalace(chartA, chartB, "A", pn));
  const bToA = keyFromPalaces.flatMap((pn) => crossFlyFromPalace(chartB, chartA, "B", pn));

  const overlays: PalaceOverlayPair[] = chartA.palaces.map((pa, idx) => {
    const pb = chartB.palaces[idx];
    const highlight =
      relMeta.focusPalaces.includes(pa.name) && relMeta.focusPalaces.includes(pb.name);
    return {
      branch: pa.earthlyBranch,
      palaceIndex: idx,
      aPalaceName: pa.name,
      aStars: pa.majorStars.map((s) => s.name).join("、") || "空宫",
      bPalaceName: pb.name,
      bStars: pb.majorStars.map((s) => s.name).join("、") || "空宫",
      highlight,
    };
  });

  const aMingInB = chartB.palaces[chartA.mingPalaceIndex]?.name ?? "";
  const bMingInA = chartA.palaces[chartB.mingPalaceIndex]?.name ?? "";

  const summaryTags: string[] = [
    `${aName}命宫叠${bName}「${aMingInB}」`,
    `${bName}命宫叠${aName}「${bMingInA}」`,
  ];

  const aMingLu = aToB.find((h) => h.fromPalaceName === "命宫" && h.mutagen === "禄");
  const aMingJi = aToB.find((h) => h.fromPalaceName === "命宫" && h.mutagen === "忌");
  const bMingLu = bToA.find((h) => h.fromPalaceName === "命宫" && h.mutagen === "禄");
  const bMingJi = bToA.find((h) => h.fromPalaceName === "命宫" && h.mutagen === "忌");
  if (aMingLu) summaryTags.push(`${aName}命禄(${aMingLu.star})入${bName}${aMingLu.toPalaceName}`);
  if (bMingLu) summaryTags.push(`${bName}命禄(${bMingLu.star})入${aName}${bMingLu.toPalaceName}`);
  if (aMingJi) summaryTags.push(`${aName}命忌(${aMingJi.star})入${bName}${aMingJi.toPalaceName}`);
  if (bMingJi) summaryTags.push(`${bName}命忌(${bMingJi.star})入${aName}${bMingJi.toPalaceName}`);

  return {
    relation,
    aName,
    bName,
    aToB,
    bToA,
    overlays,
    aMingInB,
    bMingInA,
    summaryTags,
  };
}

export function buildSynastryAiPrompt(
  chartA: ZiweiFullChart,
  chartB: ZiweiFullChart,
  report: SynastryReport,
): string {
  const relLabel =
    SYNASTRY_RELATIONS.find((r) => r.id === report.relation)?.label ?? "关系合盘";
  const schoolName = SCHOOLS[chartA.schoolConfig.school]?.name ?? "三合通用";

  const fmtHits = (hits: CrossFlyingHit[], fromName: string, toName: string) =>
    hits
      .map((h) => `${fromName}${h.fromPalaceName}[${h.fromStem}]化${h.mutagen}(${h.star})→${toName}${h.toPalaceName}`)
      .join("；");

  return [
    `【紫微斗数双盘合盘 · 确定性双向飞星与叠宫数据 · 严禁编造任何星曜】`,
    `关系场景：${relLabel}｜流派：${schoolName}`,
    `命盘 A（${report.aName}）：${chartA.gender}｜${chartA.fiveElements}｜命宫 ${chartA.palaces[chartA.mingPalaceIndex]?.heavenlyStem}${chartA.palaces[chartA.mingPalaceIndex]?.earthlyBranch}（${chartA.palaces[chartA.mingPalaceIndex]?.majorStars.map((s) => s.name).join("、") || "空宫"}）`,
    `命盘 B（${report.bName}）：${chartB.gender}｜${chartB.fiveElements}｜命宫 ${chartB.palaces[chartB.mingPalaceIndex]?.heavenlyStem}${chartB.palaces[chartB.mingPalaceIndex]?.earthlyBranch}（${chartB.palaces[chartB.mingPalaceIndex]?.majorStars.map((s) => s.name).join("、") || "空宫"}）`,
    ``,
    `【命宫互叠】`,
    `- ${report.aName}的命宫落入${report.bName}的「${report.aMingInB}」`,
    `- ${report.bName}的命宫落入${report.aName}的「${report.bMingInA}」`,
    ``,
    `【双向飞星四化入宫】`,
    `- ${report.aName} → ${report.bName}：${fmtHits(report.aToB, report.aName, report.bName)}`,
    `- ${report.bName} → ${report.aName}：${fmtHits(report.bToA, report.bName, report.aName)}`,
    ``,
    `请基于以上确定性合盘数据，用务实、接地气的白话结构化分析：`,
    `1. 核心吸引力与互补点（看双向化禄/化科与命宫互叠）；`,
    `2. 真实摩擦与雷区（看双向化忌/化权落宫，谁更容易焦虑、谁更容易掌控）；`,
    `3. 针对「${relLabel}」的具体相处与分工建议；`,
    `4. 给出 2-3 条现实中可直接观察验证的互动信号。`,
  ].join("\n");
}
