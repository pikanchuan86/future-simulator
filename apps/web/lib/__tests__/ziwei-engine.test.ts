import assert from "node:assert/strict";
import test from "node:test";
import { fromMarkdown } from "mdast-util-from-markdown";
import { normalizeChineseMarkdown } from "../ziwei/markdown-format";
import {
  analyzeBaziFromChart,
  birthHintToInput,
  buildMasterSystemContext,
  buildRectificationAiPrompt,
  buildSynastryAiPrompt,
  buildZiweiAiPrompt,
  computeBaziDayun,
  computeFlyingRays,
  computeFullHoroscope,
  computeFullZiwei,
  computeSynastry,
  detectClassicPatterns,
  equationOfTimeMinutes,
  extractBirthFromConversation,
  extractMentionedPeriods,
  extractVerdictQuote,
  findActiveDayun,
  findCity,
  getYearGanzhiLabel,
  MASTER_STATIC_SYSTEM_PREFIX,
  matchZiweiClassics,
  PALACE_GRID_POS,
  parseBirthFromText,
  QIONGTONG_120,
  runRectification,
  splitMasterFollowUps,
  surroundedIndices,
  toTrueSolarTime,
  type ZiweiProfileInput,
} from "../ziwei/index";

test("true solar time handles longitude offset, EoT, and midnight date rollovers", () => {
  const cd = findCity("成都");
  assert.ok(cd);
  // 成都 104.0665°E 相对东八区 120°E 约偏西 63.7 分钟；00:15 应回退到前一天晚子时（23:xx）
  const prev = toTrueSolarTime("2026-06-15", 0, 15, cd.longitude, cd.tzOffset);
  assert.equal(prev.dayShift, -1);
  assert.equal(prev.solarDate, "2026-06-14");
  assert.equal(prev.hour, 23);

  const hrb = findCity("哈尔滨");
  assert.ok(hrb);
  // 哈尔滨 126.5349°E 相对 120°E 约偏东 26.1 分钟；23:45 应跨到次日早子时（00:xx）
  const next = toTrueSolarTime("2026-06-15", 23, 45, hrb.longitude, hrb.tzOffset);
  assert.equal(next.dayShift, 1);
  assert.equal(next.solarDate, "2026-06-16");
  assert.equal(next.hour, 0);

  // 均时差范围在全年 [-15, +17] 分钟内
  for (let m = 1; m <= 12; m++) {
    const eot = equationOfTimeMinutes(2026, m, 15);
    assert.ok(eot > -16 && eot < 18, `unexpected EoT ${eot} for month ${m}`);
  }
});

test("computeFullZiwei produces deterministic 12 palaces, school differences, and valid 4x4 grid", () => {
  const baseInput: ZiweiProfileInput = {
    name: "测试盘",
    calendar: "solar",
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { school: "default" },
  };
  const defChart = computeFullZiwei(baseInput);
  assert.equal(defChart.palaces.length, 12);
  assert.equal(defChart.bazi, "庚午 癸未 癸丑 戊午");
  assert.equal(defChart.fiveElements, "火六局");
  assert.equal(defChart.palaces[defChart.mingPalaceIndex].name, "命宫");
  assert.equal(defChart.palaces[defChart.bodyPalaceIndex].isBodyPalace, true);

  // 所有 12 宫都映射到唯一 4x4 外圈坐标（无中心 2x2 重叠）
  const coords = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const pos = PALACE_GRID_POS[i];
    assert.ok(pos);
    assert.ok(!(pos.row >= 1 && pos.row <= 2 && pos.col >= 1 && pos.col <= 2));
    coords.add(`${pos.row},${pos.col}`);
  }
  assert.equal(coords.size, 12);

  // 切到中州派与北派飞星，庚年四化科/忌必须按流派同步变化
  const zhongzhou = computeFullZiwei({
    ...baseInput,
    schoolConfig: { school: "zhongzhou" },
  });
  const feixing = computeFullZiwei({
    ...baseInput,
    schoolConfig: { school: "feixing" },
  });

  // 1990 庚年：全书 阳武阴同；中州 阳武府同；北派 阳武同阴
  const findMutagenStar = (chart: typeof defChart, m: string) => {
    for (const p of chart.palaces) {
      for (const s of [...p.majorStars, ...p.minorStars]) {
        if (s.mutagen === m) return s.name;
      }
    }
    return "";
  };
  assert.equal(findMutagenStar(defChart, "科"), "太阴");
  assert.equal(findMutagenStar(defChart, "忌"), "天同");
  assert.equal(findMutagenStar(zhongzhou, "科"), "天府");
  assert.equal(findMutagenStar(feixing, "科"), "天同");
  assert.equal(findMutagenStar(feixing, "忌"), "太阴");
});

test("flying rays, surrounded palaces, 5-layer horoscope, and lunar input work cleanly", () => {
  const input: ZiweiProfileInput = {
    name: "飞星测试",
    calendar: "lunar",
    date: "1990-06-26",
    isLeapMonth: false,
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { school: "default" },
  };
  const chart = computeFullZiwei(input);
  assert.equal(chart.solarDate, "1990-8-16");

  const surr = surroundedIndices(chart.mingPalaceIndex);
  assert.equal(surr.opposite, (chart.mingPalaceIndex + 6) % 12);
  assert.equal(surr.career, (chart.mingPalaceIndex + 4) % 12);
  assert.equal(surr.wealth, (chart.mingPalaceIndex + 8) % 12);

  const rays = computeFlyingRays(chart.palaces, chart.mingPalaceIndex, "default");
  assert.equal(rays.length, 4);
  assert.deepEqual(
    rays.map((r) => r.mutagen),
    ["禄", "权", "科", "忌"],
  );

  const horo = computeFullHoroscope(input, "2026-12-09", 14);
  assert.equal(horo.decadal.palaceNames.length, 12);
  assert.equal(horo.yearly.palaceNames.length, 12);
  assert.equal(horo.monthly.palaceNames.length, 12);
  assert.equal(horo.daily.palaceNames.length, 12);
  assert.equal(horo.hourly.palaceNames.length, 12);
  assert.equal(horo.yearly.mutagen.length, 4);

  const prompt = buildZiweiAiPrompt(chart, horo, {
    palaceIndex: chart.mingPalaceIndex,
    activeLayer: "yearly",
    style: "plain",
    question: "今年事业和感情最该注意什么？",
  });
  assert.ok(prompt.includes("严禁重排或编造任何星曜"));
  assert.ok(prompt.includes("宫干("));
  assert.ok(prompt.includes("白话决策版"));
  assert.ok(prompt.includes("今年事业和感情最该注意什么？"));
});

test("rectification scores all 13 shichen deterministically and builds AI review prompt", () => {
  const base: ZiweiProfileInput = {
    name: "校时测试",
    calendar: "solar",
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { school: "default" },
  };
  const events = [
    { id: "e1", year: 2018, category: "career" as const, note: "换工作升职" },
    { id: "e2", year: 2021, category: "love" as const, note: "确定重要关系" },
    { id: "e3", year: 2024, category: "wealth" as const, note: "收入明显增长" },
  ];
  const ranked = runRectification(base, events);
  assert.equal(ranked.length, 13);
  // 应按 totalScore 降序排列
  for (let i = 1; i < ranked.length; i++) {
    assert.ok(ranked[i - 1].totalScore >= ranked[i].totalScore);
  }
  // 每个候选都应给出透明明细
  assert.equal(ranked[0].hits.length, 3);
  assert.ok(ranked[0].totalScore > 0);

  const aiPrompt = buildRectificationAiPrompt(base, events, ranked.slice(0, 3));
  assert.ok(aiPrompt.includes("过往大事定盘复核"));
  assert.ok(aiPrompt.includes("换工作升职"));
  assert.ok(aiPrompt.includes("候选 1"));
});

test("synastry computes bidirectional cross-chart flying stars and palace overlays", () => {
  const chartA = computeFullZiwei({
    name: "甲方",
    calendar: "solar",
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
  });
  const chartB = computeFullZiwei({
    name: "乙方",
    calendar: "solar",
    date: "1992-03-22",
    hour: 8,
    minute: 30,
    gender: "女",
    useTrueSolarTime: false,
  });

  const report = computeSynastry(chartA, chartB, "couple");
  assert.equal(report.overlays.length, 12);
  // 伴侣合盘从命宫+夫妻宫各飞 4 颗四化 = 8 条飞星
  assert.equal(report.aToB.length, 8);
  assert.equal(report.bToA.length, 8);
  assert.ok(report.aMingInB.length > 0);
  assert.ok(report.bMingInA.length > 0);
  assert.ok(report.summaryTags.length >= 4);

  const prompt = buildSynastryAiPrompt(chartA, chartB, report);
  assert.ok(prompt.includes("双盘合盘"));
  assert.ok(prompt.includes("甲方"));
  assert.ok(prompt.includes("乙方"));
  assert.ok(prompt.includes("双向飞星四化入宫"));
});

test("parseBirthFromText extracts solar/lunar dates, hours, shichen, and gender safely", () => {
  const a = parseBirthFromText("我是1992年3月22日下午3点半出生的女命，今年适合换工作吗？");
  assert.deepEqual(a, {
    date: "1992-03-22",
    hour: 15,
    minute: 30,
    gender: "女",
    calendar: "solar",
    hasTime: true,
    hasGender: true,
  });

  const b = parseBirthFromText("农历1990-6-26 午时 男 看看财运");
  assert.deepEqual(b, {
    date: "1990-06-26",
    hour: 12,
    minute: 0,
    gender: "男",
    calendar: "lunar",
    hasTime: true,
    hasGender: true,
  });

  // 普通年份讨论不应误判
  assert.equal(parseBirthFromText("2026年AI行业会怎么发展？"), null);

  // 多轮逐步补齐生辰与城市（自动开启真太阳时）
  const split = extractBirthFromConversation([
    "最近工作很纠结，1992年3月22日生的，女生",
    "大概早上8点半，成都出生",
  ]);
  assert.ok(split.complete);
  assert.equal(split.complete.date, "1992-03-22");
  assert.equal(split.complete.hour, 8);
  assert.equal(split.complete.minute, 30);
  assert.equal(split.complete.gender, "女");
  assert.equal(split.complete.cityName, "成都");
  assert.equal(birthHintToInput(split.complete).useTrueSolarTime, true);

  // 未起盘与已起盘的大师提示词
  const noChartPrompt = buildMasterSystemContext(null, null, "已提供日期 1992-03-22");
  assert.match(noChartPrompt, /刘伯温/);
  assert.match(noChartPrompt, /严禁自己瞎编/);

  const chart = computeFullZiwei(birthHintToInput(split.complete));
  const withChartPrompt = buildMasterSystemContext(chart, null);
  assert.match(withChartPrompt, /已起好确定性原盘/);
  assert.match(withChartPrompt, /成都/);
});

test("normalizeChineseMarkdown fixes CJK punctuation bold boundaries without leaking raw asterisks", () => {
  const cases = [
    "正走在**34-43岁的大限（戊申运）**上。",
    "这是**“逢机主变”**的象。",
    "你走的是**（戊申运）**这一步。",
  ];
  for (const raw of cases) {
    const fixed = normalizeChineseMarkdown(raw);
    const tree = fromMarkdown(fixed);
    const first = tree.children[0];
    assert.equal(first?.type, "paragraph");
    const strongs = first.children.filter((n) => n.type === "strong");
    assert.equal(strongs.length, 1, `expected strong node for: ${raw}`);
  }

  // 代码块内保持原样
  const fenced = "```\n正走在**（不变）**上\n```";
  assert.equal(normalizeChineseMarkdown(fenced), fenced);
});

test("parseBirthFromText handles Chinese numerals, 8-digit dates, partner synastry, and borrowed stars", () => {
  const cn = parseBirthFromText("九二年五月二十号下午三点半 女生");
  assert.ok(cn);
  assert.equal(cn.date, "1992-05-20");
  assert.equal(cn.hour, 15);
  assert.equal(cn.minute, 30);
  assert.equal(cn.gender, "女");

  const compact = parseBirthFromText("19950520 早上八点 女 上海");
  assert.ok(compact);
  assert.equal(compact.date, "1995-05-20");
  assert.equal(compact.hour, 8);
  assert.equal(compact.cityName, "上海");

  // 对话中提到对象生辰时，不覆盖本人命盘，自动识别为合盘对象
  const syn = extractBirthFromConversation([
    "1992年3月22日早8点女，今年换工作顺不顺？",
    "我对象是1994年11月5日晚上9点男，帮我们合盘看看合不合适",
  ]);
  assert.equal(syn.complete?.date, "1992-03-22");
  assert.equal(syn.partner?.date, "1994-11-05");
  assert.equal(syn.partner?.hour, 21);
  assert.equal(syn.partner?.gender, "男");

  // 空宫实借对宫星曜必须确定性写入系统提示词（1992-03-22 08:00 女的午宫借子宫天同太阴）
  const chart = computeFullZiwei(birthHintToInput(syn.complete!));
  const horo = computeFullHoroscope(birthHintToInput(syn.complete!), "2026-12-10", 12);
  const sys = buildMasterSystemContext(chart, horo);
  assert.match(sys, /空宫（实借对宫子宫\[父母\]：天同\(旺\)、太阴\(庙\)）/);
  assert.equal(getYearGanzhiLabel("2026-12-10"), "2026 丙午年");

  // 签文断语提取
  const quote = extractVerdictQuote("你好。\n\n> 今年换工作能动，但时机比结果更关键。\n\n### 细节\n正文");
  assert.equal(quote, "今年换工作能动，但时机比结果更关键。");
});

test("Layer 1+2 classics integration: 120 Qiongtong cells, strict 3-layer patterns, Ziwei quotes & dynamic follow-ups", () => {
  // 穷通宝鉴 120 格全覆盖
  assert.equal(Object.keys(QIONGTONG_120).length, 120);

  const bazi = analyzeBaziFromChart("壬申 癸卯 丁酉 甲辰");
  assert.ok(bazi);
  assert.equal(bazi.dayMaster, "丁");
  assert.equal(bazi.dayElement, "火");
  assert.equal(bazi.monthBranch, "卯");
  assert.match(bazi.ditiansui, /丁火柔中/);
  assert.match(bazi.qiongtong, /二月丁火/);

  // 严格三层格局 + 紫微三大原典匹配
  const chart = computeFullZiwei({
    calendar: "solar",
    date: "1992-03-22",
    hour: 8,
    minute: 0,
    gender: "女",
    useTrueSolarTime: false,
  });
  const patterns = detectClassicPatterns(chart);
  assert.ok(patterns.length >= 2);
  assert.ok(patterns.some((p) => Boolean(p.source)));

  const quotes = matchZiweiClassics(chart, patterns, 3);
  assert.ok(quotes.length >= 1);
  // 现代紫微研读精编要点绝不能再冒充《古籍原句》
  assert.ok(!quotes[0].book.startsWith("《"));
  assert.match(quotes[0].book, /现代紫微研读精编/);

  const sys = buildMasterSystemContext(chart, null);
  assert.match(sys, /子平八字双盘合参/);
  assert.match(sys, /紫微要义参考（现代白话精编，非古籍原文/);
  assert.doesNotMatch(sys, /紫微原典匹配|真实公版古籍/);
  assert.match(sys, /- 精编参考·/);
  // 引用纪律：只许逐字引原文连续片段，示例本身也必须是《子平真诠》原文
  assert.match(sys, /逐字照抄/);
  assert.match(sys, /印绶遇财，运喜劫地，官印亦亨，财乡则忌/);
  // 格局出处只写《全书》里真实存在的篇名或标通行格局名
  for (const pt of patterns) {
    if (pt.source) assert.doesNotMatch(pt.source, /紫微斗数全集|君臣庆会格》|紫府同宫格》|阳梁昌禄格》/);
  }

  // 确认穷通宝鉴无明显 OCR 错字（噼甲/为隹/不忌淤），滴天髓丙火为原文「甲来焚灭」
  const qtAll = Object.values(QIONGTONG_120).join("");
  assert.ok(!qtAll.includes("噼甲") && !qtAll.includes("为隹") && !qtAll.includes("不忌淤"));
  const bingBazi = analyzeBaziFromChart("壬申 癸卯 丙午 甲辰");
  assert.ok(bingBazi && bingBazi.ditiansui.includes("甲来焚灭"));

  // 流式安全拆分动态追问（不闪现半截标签，完整 JSON 和行列表都可提取）
  const streaming = splitMasterFollowUps("这是正文。\n<<<FOL");
  assert.equal(streaming.body, "这是正文。");
  assert.deepEqual(streaming.followUps, []);

  const done = splitMasterFollowUps(
    '核心结论。\n\n<<<FOLLOWUPS>>>\n["农历十月哪几周最适合谈薪？", "2027年跳槽和今年比哪个时机更稳？", "廉贞化忌的人际坑怎么避开？"]',
  );
  assert.equal(done.body, "核心结论。");
  assert.equal(done.followUps.length, 3);
  assert.equal(done.followUps[0], "农历十月哪几周最适合谈薪？");
  assert.equal(done.followUps[1], "2027年跳槽和今年比哪个时机更稳？");
});

test("Bazi 10-year Dayun, arbitrary year/month horoscope lookup, and static KV cache prefix invariant", () => {
  // 1992-03-22 女（壬申阳年女命 -> 逆排；月柱癸卯逆推 -> 壬寅、辛丑、庚子、己亥）
  const dayun = computeBaziDayun("壬申 癸卯 丁酉 甲辰", "1992-03-22", "女");
  assert.ok(dayun);
  assert.equal(dayun.direction, "逆排");
  assert.equal(dayun.steps.length, 8);
  assert.equal(dayun.steps[0].ganZhi, "壬寅");
  assert.equal(dayun.steps[1].ganZhi, "辛丑");
  assert.equal(dayun.steps[2].ganZhi, "庚子");
  assert.equal(dayun.steps[3].ganZhi, "己亥");

  const active2026 = findActiveDayun(dayun, 2026);
  assert.ok(active2026);
  assert.equal(active2026.ganZhi, "庚子");

  // 阳年男命 -> 顺排（癸卯顺推 -> 甲辰、乙巳）
  const maleDayun = computeBaziDayun("壬申 癸卯 丁酉 甲辰", "1992-03-22", "男");
  assert.ok(maleDayun);
  assert.equal(maleDayun.direction, "顺排");
  assert.equal(maleDayun.steps[0].ganZhi, "甲辰");

  // 跨年/流月识别
  const periods = extractMentionedPeriods("明年和后年哪个更适合跳槽？2027年5月怎么样？", "2026-12-10");
  assert.ok(periods.some((p) => p.isoDate.startsWith("2027-05")));
  assert.ok(periods.some((p) => p.isoDate.startsWith("2028-")));

  // 静态前缀置顶不变式：不同命盘、不同跨年追问共享完全一致的开头前缀（命中 oMLX KV Prefix Cache）
  const inp = { calendar: "solar" as const, date: "1992-03-22", hour: 8, minute: 0, gender: "女" as const, useTrueSolarTime: false };
  const chart = computeFullZiwei(inp);
  const horo2026 = computeFullHoroscope(inp, "2026-12-10", 12);
  const horo2027 = computeFullHoroscope(inp, "2027-06-15", 12);
  const sysBase = buildMasterSystemContext(chart, horo2026);
  const sysExtra = buildMasterSystemContext(chart, horo2026, "", undefined, [
    { label: "2027年", includeMonth: false, horoscope: horo2027 },
  ]);
  assert.ok(sysBase.startsWith(MASTER_STATIC_SYSTEM_PREFIX));
  assert.ok(sysExtra.startsWith(MASTER_STATIC_SYSTEM_PREFIX));
  // 同一用户不同轮次追问跨年，前面整段原盘+格局+八字大运完全逐字节一致
  assert.ok(sysExtra.startsWith(sysBase));
  assert.match(sysExtra, /针对本次追问的跨年\/流月精确叠盘/);
  assert.match(sysExtra, /2027 丁未年/);
  assert.match(sysExtra, /八字十年大运/);
});
