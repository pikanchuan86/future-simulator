// 紫微斗数流派规则与十天干四化表（对标文墨天机多流派排盘设置）。

export type SchoolId = "default" | "zhongzhou" | "feixing" | "guben";
export type YearDivide = "normal" | "exact";
export type DayDivide = "forward" | "current";
export type AgeDivide = "normal" | "birthday";

export type SchoolConfig = {
  school: SchoolId;
  yearDivide: YearDivide; // normal = 正月初一换年, exact = 立春换年
  horoscopeDivide: YearDivide; // 流年分界
  dayDivide: DayDivide; // forward = 晚子时算次日, current = 晚子时算当日
  ageDivide: AgeDivide; // normal = 自然虚岁, birthday = 按生日
};

export const DEFAULT_SCHOOL_CONFIG: SchoolConfig = {
  school: "default",
  yearDivide: "normal",
  horoscopeDivide: "normal",
  dayDivide: "forward",
  ageDivide: "normal",
};

export type MutagenType = "禄" | "权" | "科" | "忌";
export const MUTAGEN_ORDER: readonly MutagenType[] = ["禄", "权", "科", "忌"] as const;

export type HeavenlyStem = "甲" | "乙" | "丙" | "丁" | "戊" | "己" | "庚" | "辛" | "壬" | "癸";

export const STEM_KEY_MAP: Record<HeavenlyStem, string> = {
  甲: "jiaHeavenly",
  乙: "yiHeavenly",
  丙: "bingHeavenly",
  丁: "dingHeavenly",
  戊: "wuHeavenly",
  己: "jiHeavenly",
  庚: "gengHeavenly",
  辛: "xinHeavenly",
  壬: "renHeavenly",
  癸: "guiHeavenly",
};

// 星名（中文）→ iztro 内部 StarName key（用于传入 astro.config({ mutagens })）
export const STAR_ZH_TO_KEY: Record<string, string> = {
  紫微: "ziweiMaj",
  天机: "tianjiMaj",
  太阳: "taiyangMaj",
  武曲: "wuquMaj",
  天同: "tiantongMaj",
  廉贞: "lianzhenMaj",
  天府: "tianfuMaj",
  太阴: "taiyinMaj",
  贪狼: "tanlangMaj",
  巨门: "jumenMaj",
  天相: "tianxiangMaj",
  天梁: "tianliangMaj",
  七杀: "qishaMaj",
  破军: "pojunMaj",
  文昌: "wenchangMin",
  文曲: "wenquMin",
  左辅: "zuofuMin",
  右弼: "youbiMin",
};

// 通用全书四化表（顺序：[禄, 权, 科, 忌]）
export const BASE_MUTAGEN_TABLE: Record<HeavenlyStem, [string, string, string, string]> = {
  甲: ["廉贞", "破军", "武曲", "太阳"],
  乙: ["天机", "天梁", "紫微", "太阴"],
  丙: ["天同", "天机", "文昌", "廉贞"],
  丁: ["太阴", "天同", "天机", "巨门"],
  戊: ["贪狼", "太阴", "右弼", "天机"],
  己: ["武曲", "贪狼", "天梁", "文曲"],
  庚: ["太阳", "武曲", "太阴", "天同"],
  辛: ["巨门", "太阳", "文曲", "文昌"],
  壬: ["天梁", "紫微", "左辅", "武曲"],
  癸: ["破军", "巨门", "太阴", "贪狼"],
};

export type SchoolMeta = {
  id: SchoolId;
  name: string;
  shortName: string;
  description: string;
  iztroAlgorithm: "default" | "zhongzhou";
  mutagenOverrides: Partial<Record<HeavenlyStem, [string, string, string, string]>>;
};

export const SCHOOLS: Record<SchoolId, SchoolMeta> = {
  default: {
    id: "default",
    name: "三合全书（通用）",
    shortName: "三合通用",
    description: "最广泛使用的现代通行派：庚干「阳武阴同」，壬干「梁紫左武」。",
    iztroAlgorithm: "default",
    mutagenOverrides: {},
  },
  zhongzhou: {
    id: "zhongzhou",
    name: "中州派（王亭之）",
    shortName: "中州派",
    description: "中州派安星法（命主按生年地支起例），庚干「阳武府同」，壬干「梁紫府武」。",
    iztroAlgorithm: "zhongzhou",
    mutagenOverrides: {
      庚: ["太阳", "武曲", "天府", "天同"],
      壬: ["天梁", "紫微", "天府", "武曲"],
    },
  },
  feixing: {
    id: "feixing",
    name: "北派飞星（钦天四化）",
    shortName: "北派飞星",
    description: "重宫干四化与自化象义：庚干「阳武同阴」（天同化科、太阴化忌）。",
    iztroAlgorithm: "default",
    mutagenOverrides: {
      庚: ["太阳", "武曲", "天同", "太阴"],
    },
  },
  guben: {
    id: "guben",
    name: "全书古本（庚阳武府同）",
    shortName: "全书古本",
    description: "沿用全书安星法，庚干改用「太阳、武曲、天府、天同」，戊干「贪阴右机」。",
    iztroAlgorithm: "default",
    mutagenOverrides: {
      庚: ["太阳", "武曲", "天府", "天同"],
    },
  },
};

export const SCHOOL_LIST: SchoolMeta[] = Object.values(SCHOOLS);

export function mutagenTableForSchool(
  school: SchoolId,
): Record<HeavenlyStem, [string, string, string, string]> {
  const meta = SCHOOLS[school] ?? SCHOOLS.default;
  return {
    ...BASE_MUTAGEN_TABLE,
    ...meta.mutagenOverrides,
  };
}

/**
 * 构建传入 iztro astro.config({ mutagens }) 的完整四化映射，确保生年/运限四化与飞星完全一致。
 */
export function iztroMutagenConfig(school: SchoolId): Record<string, string[]> {
  const table = mutagenTableForSchool(school);
  const out: Record<string, string[]> = {};
  for (const [stem, stars] of Object.entries(table) as [HeavenlyStem, [string, string, string, string]][]) {
    out[STEM_KEY_MAP[stem]] = stars.map((s) => STAR_ZH_TO_KEY[s]).filter(Boolean);
  }
  return out;
}
