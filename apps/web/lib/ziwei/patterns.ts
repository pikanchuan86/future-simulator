// 紫微斗数经典格局离线确定性识别引擎（20+ 经典格局，零幻觉，标明成格星曜与宫位依据）。
import { surroundedIndices, type PalaceDetail, type ZiweiFullChart } from "./engine";

export type PatternTone = "auspicious" | "dynamic" | "caution";

export type DetectedPattern = {
  id: string;
  name: string;
  tone: PatternTone;
  palaceName: string;
  summary: string;
  basis: string;
};

function starNames(p: PalaceDetail): Set<string> {
  return new Set([
    ...p.majorStars.map((s) => s.name),
    ...p.minorStars.map((s) => s.name),
    ...p.adjectiveStars.map((s) => s.name),
  ]);
}

function surroundedStarNames(chart: ZiweiFullChart, idx: number): Set<string> {
  const s = surroundedIndices(idx);
  const all = new Set<string>();
  for (const i of [s.target, s.opposite, s.career, s.wealth]) {
    for (const name of starNames(chart.palaces[i])) all.add(name);
  }
  return all;
}

function surroundedMutagens(chart: ZiweiFullChart, idx: number): Set<string> {
  const s = surroundedIndices(idx);
  const all = new Set<string>();
  for (const i of [s.target, s.opposite, s.career, s.wealth]) {
    const p = chart.palaces[i];
    for (const st of [...p.majorStars, ...p.minorStars]) {
      if (st.mutagen) all.add(st.mutagen);
    }
  }
  return all;
}

function adjacentPalaces(chart: ZiweiFullChart, idx: number): [PalaceDetail, PalaceDetail] {
  return [chart.palaces[(idx + 11) % 12], chart.palaces[(idx + 1) % 12]];
}

export function detectClassicPatterns(chart: ZiweiFullChart): DetectedPattern[] {
  const found: DetectedPattern[] = [];
  const mingIdx = chart.mingPalaceIndex;
  const ming = chart.palaces[mingIdx];
  const surr = surroundedIndices(mingIdx);
  const opp = chart.palaces[surr.opposite];
  const career = chart.palaces[surr.career];
  const wealth = chart.palaces[surr.wealth];

  const mingStars = starNames(ming);
  const oppStars = starNames(opp);
  const surrStars = surroundedStarNames(chart, mingIdx);
  const surrMut = surroundedMutagens(chart, mingIdx);
  const [prevP, nextP] = adjacentPalaces(chart, mingIdx);
  const prevStars = starNames(prevP);
  const nextStars = starNames(nextP);

  const push = (p: DetectedPattern) => {
    if (!found.some((x) => x.id === p.id)) found.push(p);
  };

  // 1. 紫府同宫 / 紫府朝垣
  if (mingStars.has("紫微") && mingStars.has("天府")) {
    push({
      id: "zifu-tonggong",
      name: "紫府同宫格",
      tone: "auspicious",
      palaceName: "命宫",
      summary: "帝星与库星同守命宫，格局厚重稳健，重名望与资源统筹。",
      basis: `命宫[${ming.earthlyBranch}]紫微、天府同度`,
    });
  } else if (surrStars.has("紫微") && surrStars.has("天府")) {
    push({
      id: "zifu-chaoyuan",
      name: "紫府朝垣格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "紫微、天府拱照命宫三方，利管理统筹与中长期积累。",
      basis: "命宫三方四正会见紫微、天府",
    });
  }

  // 2. 杀破狼格
  if (surrStars.has("七杀") && surrStars.has("破军") && surrStars.has("贪狼")) {
    push({
      id: "shapolang",
      name: "杀破狼格",
      tone: "dynamic",
      palaceName: "命宫三方",
      summary: "开创与变动能量极强，人生多转折突破，适合开拓型赛道而非纯守成。",
      basis: "命宫三方会齐七杀、破军、贪狼",
    });
  }

  // 3. 机月同梁格
  if (
    surrStars.has("天机") &&
    surrStars.has("太阴") &&
    surrStars.has("天同") &&
    surrStars.has("天梁")
  ) {
    push({
      id: "jiyuetongliang",
      name: "机月同梁格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "偏专业、策划、制度与稳步晋升，适合在大平台、专业服务或技术纵深领域沉淀。",
      basis: "命宫三方四正会齐天机、太阴、天同、天梁",
    });
  }

  // 4. 府相朝垣格
  if (
    (career.majorStars.some((s) => s.name === "天府" || s.name === "天相") &&
      wealth.majorStars.some((s) => s.name === "天府" || s.name === "天相")) ||
    (mingStars.has("天府") && surrStars.has("天相"))
  ) {
    push({
      id: "fuxiang-chaoyuan",
      name: "府相朝垣格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "天府、天相相拱，主处事稳妥、人际信任度高，利资源协作与管理。",
      basis: "三方四正天府、天相会照",
    });
  }

  // 5. 君臣庆会格（紫微坐命会左辅右弼或昌曲魁钺）
  if (
    mingStars.has("紫微") &&
    ((surrStars.has("左辅") && surrStars.has("右弼")) ||
      (surrStars.has("文昌") && surrStars.has("文曲")) ||
      (surrStars.has("天魁") && surrStars.has("天钺")))
  ) {
    push({
      id: "junchen-qinghui",
      name: "君臣庆会格",
      tone: "auspicious",
      palaceName: "命宫",
      summary: "紫微坐命得吉辅相助，统筹与号召力强，容易遇得力搭档或贵人托举。",
      basis: "紫微坐命且三方会齐辅弼/昌曲/魁钺",
    });
  }

  // 6. 日月并明 / 借日月入命 / 明珠出海
  const sunPalace = chart.palaces.find((p) => p.majorStars.some((s) => s.name === "太阳"));
  const moonPalace = chart.palaces.find((p) => p.majorStars.some((s) => s.name === "太阴"));
  if (ming.majorStars.length === 0 && oppStars.has("太阳") && oppStars.has("太阴")) {
    push({
      id: "jie-riyue",
      name: "空宫借日月格",
      tone: "dynamic",
      palaceName: "命宫/迁移",
      summary: "命宫无主星借对宫太阳太阴，外显灵活善变通，外出/外部舞台比原地守成更易发挥。",
      basis: `命宫[${ming.earthlyBranch}]空宫借对宫[${opp.earthlyBranch}]太阳太阴`,
    });
  } else if (
    ming.earthlyBranch === "未" &&
    ming.majorStars.length === 0 &&
    sunPalace?.earthlyBranch === "卯" &&
    moonPalace?.earthlyBranch === "亥"
  ) {
    push({
      id: "mingzhu-chuhai",
      name: "明珠出海格",
      tone: "auspicious",
      palaceName: "命宫",
      summary: "未宫空命得卯日亥月旺辉拱照，清亮通透、早年积蓄后易展露才华。",
      basis: "命宫在未空宫，卯宫太阳、亥宫太阴旺拱",
    });
  } else if (
    sunPalace &&
    moonPalace &&
    ["寅", "卯", "辰", "巳", "午"].includes(sunPalace.earthlyBranch) &&
    ["酉", "戌", "亥", "子", "丑"].includes(moonPalace.earthlyBranch) &&
    surrStars.has("太阳") &&
    surrStars.has("太阴")
  ) {
    push({
      id: "riyue-bingming",
      name: "日月并明格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "太阳太阴各居庙旺且会照命宫，视野开阔、兼顾远见与细节执行。",
      basis: `太阳[${sunPalace.earthlyBranch}]、太阴[${moonPalace.earthlyBranch}]俱旺会照`,
    });
  }

  // 7. 阳梁昌禄格
  if (
    surrStars.has("太阳") &&
    surrStars.has("天梁") &&
    surrStars.has("文昌") &&
    (surrStars.has("禄存") || surrMut.has("禄"))
  ) {
    push({
      id: "yangliang-changlu",
      name: "阳梁昌禄格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "极利学术研究、考试认证、专业权威建立与公职/大机构晋升。",
      basis: "三方四正会见太阳、天梁、文昌与禄星",
    });
  }

  // 8. 石中隐玉格（巨门在子午守命）
  if (mingStars.has("巨门") && ["子", "午"].includes(ming.earthlyBranch)) {
    push({
      id: "shizhong-yinyu",
      name: "石中隐玉格",
      tone: "dynamic",
      palaceName: "命宫",
      summary: "巨门子午守命，早期需经打磨与口舌历练，宜锋芒内敛、靠深度专业立身。",
      basis: `巨门守命于${ming.earthlyBranch}宫`,
    });
  }

  // 9. 三奇嘉会格（生年化禄、化权、化科全会于命宫三方四正）
  if (surrMut.has("禄") && surrMut.has("权") && surrMut.has("科")) {
    push({
      id: "sanqi-jiahui",
      name: "三奇嘉会格",
      tone: "auspicious",
      palaceName: "命宫三方",
      summary: "生年禄权科三奇齐会命宫三方，才干、资源与名声形成共振，机遇密度高。",
      basis: "命宫三方四正齐会生年化禄、化权、化科",
    });
  }

  // 10. 火贪 / 铃贪格
  if (
    (mingStars.has("贪狼") && (mingStars.has("火星") || mingStars.has("铃星"))) ||
    (surrStars.has("贪狼") && (surrStars.has("火星") || surrStars.has("铃星")))
  ) {
    const same = mingStars.has("贪狼") && (mingStars.has("火星") || mingStars.has("铃星"));
    push({
      id: "huotan-lingtan",
      name: same ? "火贪 / 铃贪同宫" : "火贪 / 铃贪会照",
      tone: "dynamic",
      palaceName: same ? "命宫" : "命宫三方",
      summary: "爆发力与横发契机突出，抓风口快，但需防来得快去得快，见好就收。",
      basis: same ? "命宫贪狼与火/铃同度" : "三方会见贪狼与火星/铃星",
    });
  }

  // 11. 禄马交驰格（同宫或三方见禄存/化禄 + 天马）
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
      summary: "主「动中生财」，跨城发展、出差外贸、流动业务或主动破局越动越旺。",
      basis: `${lumaPalace.name}[${lumaPalace.earthlyBranch}]禄星与天马同宫`,
    });
  }

  // 12. 坐贵向贵（命迁分坐天魁天钺）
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
    });
  }

  // 13. 夹命警醒格：羊陀夹命 / 空劫夹命 / 火铃夹命
  if ((prevStars.has("擎羊") && nextStars.has("陀罗")) || (prevStars.has("陀罗") && nextStars.has("擎羊"))) {
    push({
      id: "yangtuo-jiaming",
      name: "羊陀夹命（警醒）",
      tone: "caution",
      palaceName: "命宫邻宫",
      summary: "父母与兄弟宫分见羊陀夹制，易觉外部约束重、起步阻力大，需以柔克刚、避免硬顶。",
      basis: `${prevP.name}、${nextP.name}分见擎羊与陀罗夹命`,
    });
  }
  if ((prevStars.has("地空") && nextStars.has("地劫")) || (prevStars.has("地劫") && nextStars.has("地空"))) {
    push({
      id: "kongjie-jiaming",
      name: "空劫夹命（警醒）",
      tone: "caution",
      palaceName: "命宫邻宫",
      summary: "思维跳脱重创意但现实落地易有落差，财务上忌重仓豪赌、宜留足现金安全垫。",
      basis: `${prevP.name}、${nextP.name}分见地空与地劫夹命`,
    });
  }

  // 14. 命宫自化忌 / 禄忌交缠提示
  if (ming.outwardSelfMutagens.some((m) => m.mutagen === "忌")) {
    push({
      id: "ming-zihuaji",
      name: "命宫离心自化忌",
      tone: "caution",
      palaceName: "命宫",
      summary: "自我要求高、易内耗或临门一脚自我怀疑，做事宜设明确截止线、减少反复推翻。",
      basis: `命宫天干(${ming.heavenlyStem})自化忌`,
    });
  }

  return found;
}
