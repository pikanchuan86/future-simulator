// 紫微斗数经典格局离线确定性识别引擎：
// 融合 MIT 严谨三层格局判定（必须成立 / 加分项 / 破格警示 + 古籍出处）与飞星/空宫专项格局，零幻觉。
import { surroundedIndices, type PalaceDetail, type ZiweiFullChart } from "./engine";
import {
  detectPatterns as detectStrictPatterns,
  type Pattern as StrictPattern,
  type RefPalace,
  type RefSiHua,
  type RefStar,
  type RefZiweiChart,
} from "./classic-patterns-v2";

export type PatternTone = "auspicious" | "dynamic" | "caution";

export type DetectedPattern = {
  id: string;
  name: string;
  tone: PatternTone;
  palaceName: string;
  summary: string;
  basis: string;
  source?: string;
  conditions?: {
    required: string[];
    bonus?: string[];
    breaking?: string[];
  };
};

const BRANCH_TO_NUM: Record<string, number> = {
  子: 0, 丑: 1, 寅: 2, 卯: 3, 辰: 4, 巳: 5,
  午: 6, 未: 7, 申: 8, 酉: 9, 戌: 10, 亥: 11,
};

const STEM_TO_NUM: Record<string, number> = {
  甲: 0, 乙: 1, 丙: 2, 丁: 3, 戊: 4, 己: 5, 庚: 6, 辛: 7, 壬: 8, 癸: 9,
};

const LUCKY_STARS = new Set(["左辅", "右弼", "文昌", "文曲", "天魁", "天钺", "禄存", "天马"]);
const SHA_STARS = new Set(["擎羊", "陀罗", "火星", "铃星", "地空", "地劫"]);

function normalizeBrightness(raw: string): "bright" | "normal" | "dim" | undefined {
  if (!raw) return undefined;
  if (raw === "庙" || raw === "旺") return "bright";
  if (raw === "得" || raw === "利" || raw === "平") return "normal";
  if (raw === "不" || raw === "闲" || raw === "陷") return "dim";
  return undefined;
}

function normalizePalaceNameForRef(name: string): string {
  if (name.endsWith("宫")) return name;
  return `${name}宫`;
}

function toRefChart(chart: ZiweiFullChart): RefZiweiChart {
  const mingBranch = BRANCH_TO_NUM[chart.palaces[chart.mingPalaceIndex]?.earthlyBranch] ?? 0;
  const bodyPalace = chart.palaces.find((p) => p.isBodyPalace);
  const shenBranch = bodyPalace ? (BRANCH_TO_NUM[bodyPalace.earthlyBranch] ?? mingBranch) : mingBranch;

  const palaces: RefPalace[] = chart.palaces.map((p) => {
    const stars: RefStar[] = [];
    const pushStar = (
      s: { name: string; brightness: string; mutagen: string },
      defaultType: RefStar["type"],
    ) => {
      const siHua =
        s.mutagen === "禄" || s.mutagen === "权" || s.mutagen === "科" || s.mutagen === "忌"
          ? (s.mutagen as RefSiHua)
          : undefined;
      let type = defaultType;
      if (defaultType !== "major") {
        if (SHA_STARS.has(s.name)) type = "sha";
        else if (LUCKY_STARS.has(s.name)) type = "lucky";
      }
      stars.push({
        name: s.name,
        type,
        brightness: normalizeBrightness(s.brightness),
        ...(siHua ? { siHua } : {}),
      });
    };

    for (const s of p.majorStars) pushStar(s, "major");
    for (const s of p.minorStars) pushStar(s, "minor");
    for (const s of p.adjectiveStars) pushStar(s, "minor");

    return {
      branch: BRANCH_TO_NUM[p.earthlyBranch] ?? 0,
      stem: STEM_TO_NUM[p.heavenlyStem] ?? 0,
      name: normalizePalaceNameForRef(p.name),
      stars,
      isMingGong: p.index === chart.mingPalaceIndex,
      isShenGong: p.isBodyPalace,
    };
  });

  palaces.sort((a, b) => a.branch - b.branch);
  return { mingGongBranch: mingBranch, shenGongBranch: shenBranch, palaces };
}

function strictLevelToTone(level: StrictPattern["level"]): PatternTone {
  if (level === "excellent" || level === "good") return "auspicious";
  if (level === "caution") return "caution";
  return "dynamic";
}

function starNames(p: PalaceDetail): Set<string> {
  return new Set([
    ...p.majorStars.map((s) => s.name),
    ...p.minorStars.map((s) => s.name),
    ...p.adjectiveStars.map((s) => s.name),
  ]);
}

function adjacentPalaces(chart: ZiweiFullChart, idx: number): [PalaceDetail, PalaceDetail] {
  return [chart.palaces[(idx + 11) % 12], chart.palaces[(idx + 1) % 12]];
}

export function detectClassicPatterns(chart: ZiweiFullChart): DetectedPattern[] {
  const found: DetectedPattern[] = [];
  const seenKey = new Set<string>();

  const push = (p: DetectedPattern) => {
    const key = p.name.replace(/格$|（警醒）$/g, "");
    if (seenKey.has(key)) return;
    seenKey.add(key);
    found.push(p);
  };

  // 1. 先跑严谨三层古籍格局引擎（34+ 格局：成立条件 / 加分 / 破格警示 / 古书出处）
  const ref = toRefChart(chart);
  const strictHits = detectStrictPatterns(ref);
  for (const sp of strictHits) {
    const req = sp.conditions?.required?.join("；") || "";
    const brk = sp.conditions?.breaking?.length ? `（破格留意：${sp.conditions.breaking.join("；")}）` : "";
    push({
      id: `strict-${sp.name}`,
      name: sp.name.endsWith("格") || sp.level === "caution" ? sp.name : `${sp.name}格`,
      tone: strictLevelToTone(sp.level),
      palaceName: sp.palaces.join("/"),
      summary: sp.description,
      basis: `${req}${brk}` || sp.palaces.join("、"),
      source: sp.source,
      conditions: sp.conditions,
    });
  }

  // 2. 补充空宫借星、禄马交驰、坐贵向贵与命宫自化忌等特色格局
  const mingIdx = chart.mingPalaceIndex;
  const ming = chart.palaces[mingIdx];
  const surr = surroundedIndices(mingIdx);
  const opp = chart.palaces[surr.opposite];
  const mingStars = starNames(ming);
  const oppStars = starNames(opp);
  const [prevP, nextP] = adjacentPalaces(chart, mingIdx);
  const prevStars = starNames(prevP);
  const nextStars = starNames(nextP);

  if (ming.majorStars.length === 0 && oppStars.has("太阳") && oppStars.has("太阴")) {
    push({
      id: "jie-riyue",
      name: "空宫借日月格",
      tone: "dynamic",
      palaceName: "命宫/迁移",
      summary: "命宫无主星借对宫太阳太阴，外显灵活善变通，外出/外部舞台比原地守成更易发挥。",
      basis: `命宫[${ming.earthlyBranch}]空宫借对宫[${opp.earthlyBranch}]太阳太阴`,
      source: "《紫微斗数全书·斗数骨髓赋》（原文作「命无正曜」）",
    });
  }

  const lumaPalace = chart.palaces.find((p) => {
    const ns = starNames(p);
    const hasLu = ns.has("禄存") || [...p.majorStars, ...p.minorStars].some((s) => s.mutagen === "禄");
    return hasLu && ns.has("天马");
  });
  if (lumaPalace) {
    push({
      id: "luma-jiaochi",
      name: "禄马交驰格",
      tone: "auspicious",
      palaceName: lumaPalace.name,
      summary: "主「动中生财」，跨城发展、流动业务或主动破局越动越旺。",
      basis: `${lumaPalace.name}[${lumaPalace.earthlyBranch}]禄星与天马同宫`,
      source: "《紫微斗数全书·诸星问答论·问天马星所主若何》",
    });
  }

  if (
    (mingStars.has("天魁") && oppStars.has("天钺")) ||
    (mingStars.has("天钺") && oppStars.has("天魁"))
  ) {
    push({
      id: "zuogui-xianggui",
      name: "坐贵向贵格",
      tone: "auspicious",
      palaceName: "命宫/迁移",
      summary: "天魁天钺分居命迁，逢关键节点常得明暗贵人指点或制度机遇。",
      basis: "命宫与迁移宫分守天魁、天钺",
      source: "《紫微斗数全书·定贵局》",
    });
  }

  if ((prevStars.has("擎羊") && nextStars.has("陀罗")) || (prevStars.has("陀罗") && nextStars.has("擎羊"))) {
    push({
      id: "yangtuo-jiaming",
      name: "羊陀夹命（警醒）",
      tone: "caution",
      palaceName: "命宫邻宫",
      summary: "父母与兄弟宫分见羊陀夹制，易觉外部约束重、起步阻力大，需以柔克刚。",
      basis: `${prevP.name}、${nextP.name}分见擎羊与陀罗夹命`,
      source: "《紫微斗数全书·论诸星同垣各司所宜分别富贵贫贱夭寿》",
    });
  }

  if (ming.outwardSelfMutagens.some((m) => m.mutagen === "忌")) {
    push({
      id: "ming-zihuaji",
      name: "命宫离心自化忌",
      tone: "caution",
      palaceName: "命宫",
      summary: "自我要求高、易内耗或临门一脚自我怀疑，做事宜设明确截止线、减少反复推翻。",
      basis: `命宫天干(${ming.heavenlyStem})自化忌`,
      source: "飞星派四化自化诀（后世飞星派口诀，非《全书》原文）",
    });
  }

  return found;
}
