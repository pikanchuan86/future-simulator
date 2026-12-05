// 紫微斗数排盘封装。排盘必须确定性(用 iztro 离线算),LLM 只负责解读,绝不自己排星。
import { astro } from "iztro";

export type Gender = "男" | "女";

export type ZiweiInput = {
  solarDate: string; // 公历 "1990-08-16"
  hour: number; // 出生小时 0-23(24 时制)
  gender: Gender;
};

// 24 时制小时 → iztro 时辰索引(0=早子 00:00-01:00 … 11=亥 … 12=晚子 23:00-24:00)
export function hourToTimeIndex(hour: number): number {
  if (hour === 23) return 12;
  return Math.floor((hour + 1) / 2);
}

const SHICHEN = [
  "早子", "丑", "寅", "卯", "辰", "巳",
  "午", "未", "申", "酉", "戌", "亥", "晚子",
];
export function timeIndexLabel(i: number): string {
  return (SHICHEN[i] ?? "未知") + "时";
}

export type ZiweiPalace = {
  name: string; // 宫名(命宫/兄弟/夫妻…)
  ganzhi: string; // 该宫天干地支
  isBody: boolean; // 是否身宫
  majorStars: string; // 主星(含庙旺平陷)
  minorStars: string; // 辅星 + 煞星 + 杂曜
};

export type ZiweiChart = {
  solarDate: string;
  lunarDate: string;
  bazi: string; // 四柱八字
  shichen: string;
  gender: Gender;
  soul: string; // 命主
  body: string; // 身主
  fiveElements: string; // 五行局
  palaces: ZiweiPalace[];
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export function computeZiwei(input: ZiweiInput): ZiweiChart {
  const ti = hourToTimeIndex(input.hour);
  const a: any = astro.bySolar(input.solarDate, ti, input.gender, true, "zh-CN");
  return {
    solarDate: a.solarDate,
    lunarDate: a.lunarDate,
    bazi: a.chineseDate,
    shichen: timeIndexLabel(ti),
    gender: input.gender,
    soul: a.soul,
    body: a.body,
    fiveElements: a.fiveElementsClass,
    palaces: a.palaces.map((p: any) => ({
      name: p.name,
      ganzhi: `${p.heavenlyStem}${p.earthlyBranch}`,
      isBody: !!p.isBodyPalace,
      majorStars: p.majorStars
        .map((s: any) => s.name + (s.brightness ? `(${s.brightness})` : ""))
        .join("、"),
      minorStars: [
        ...(p.minorStars ?? []),
        ...(p.adjectiveStars ?? []),
      ]
        .map((s: any) => s.name)
        .join("、"),
    })),
  };
}

export type ZiweiHoroscope = {
  date: string;
  decadal: string; // 当前大限 干支
  decadalMutagen: string[]; // 大限四化(禄权科忌)
  yearlyMutagen: string[]; // 流年四化
};

// 某个日期的运限(大限 + 流年四化),用于运势解读
export function ziweiHoroscope(
  input: ZiweiInput,
  dateStr: string,
): ZiweiHoroscope {
  const ti = hourToTimeIndex(input.hour);
  const a: any = astro.bySolar(input.solarDate, ti, input.gender, true, "zh-CN");
  const h: any = a.horoscope(dateStr);
  return {
    date: dateStr,
    decadal: `${h.decadal?.heavenlyStem ?? ""}${h.decadal?.earthlyBranch ?? ""}`,
    decadalMutagen: h.decadal?.mutagen ?? [],
    yearlyMutagen: h.yearly?.mutagen ?? [],
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// 命盘 → 紧凑文本,喂给建联解读(它只解读、不排盘)
export function chartToPrompt(c: ZiweiChart, horo?: ZiweiHoroscope): string {
  const lines = [
    `【紫微命盘 · ${c.gender}】公历 ${c.solarDate}(农历 ${c.lunarDate} ${c.shichen})`,
    `八字:${c.bazi}`,
    `命主:${c.soul}　身主:${c.body}　五行局:${c.fiveElements}`,
    `十二宫:`,
    ...c.palaces.map(
      (p) =>
        `· ${p.name}[${p.ganzhi}]${p.isBody ? "(身宫)" : ""}:主星 ${p.majorStars || "无"};辅煞 ${p.minorStars || "无"}`,
    ),
  ];
  if (horo) {
    lines.push(
      `运限(${horo.date}):大限 ${horo.decadal},大限四化 ${horo.decadalMutagen.join("、") || "无"};流年四化 ${horo.yearlyMutagen.join("、") || "无"}`,
    );
  }
  return lines.join("\n");
}
