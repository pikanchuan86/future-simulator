// 文墨天机对标黄金逐星校对测试集：
// 覆盖阳男顺行、阴女顺行、阴男逆行、早晚子时、立春/正月初一换年、农历闰月、
// 东西部真太阳时跨时辰/跨日、四大流派 10 天干四化矩阵、14 主星守恒与格局识别。
import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFlyingRays,
  computeFullHoroscope,
  computeFullZiwei,
  detectClassicPatterns,
  findCity,
  mutagenTableForSchool,
  type HeavenlyStem,
  type SchoolId,
  type ZiweiFullChart,
} from "../ziwei/index";

const FOURTEEN_MAJOR_STARS = [
  "紫微", "天机", "太阳", "武曲", "天同", "廉贞",
  "天府", "太阴", "贪狼", "巨门", "天相", "天梁", "七杀", "破军",
];

function assertStarConservation(chart: ZiweiFullChart) {
  assert.equal(chart.palaces.length, 12);
  const seenMajor: string[] = [];
  let bodyCount = 0;
  let mingCount = 0;
  for (const p of chart.palaces) {
    if (p.isBodyPalace) bodyCount += 1;
    if (p.name === "命宫") mingCount += 1;
    for (const s of p.majorStars) seenMajor.push(s.name);
    // 每宫必须能算出唯一 4 条宫干飞星四化（禄权科忌）
    const rays = computeFlyingRays(chart.palaces, p.index, chart.schoolConfig.school);
    assert.equal(rays.length, 4);
    assert.deepEqual(rays.map((r) => r.mutagen), ["禄", "权", "科", "忌"]);
  }
  assert.equal(mingCount, 1);
  assert.equal(bodyCount, 1);
  assert.deepEqual([...seenMajor].sort(), [...FOURTEEN_MAJOR_STARS].sort());
}

test("golden case 1: 1990-08-16 午时 阳男顺行（庚午年）逐宫核对", () => {
  const c = computeFullZiwei({
    calendar: "solar",
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { school: "default" },
  });
  assertStarConservation(c);
  assert.equal(c.bazi, "庚午 癸未 癸丑 戊午");
  assert.equal(c.fiveElements, "火六局");
  assert.equal(c.soul, "巨门");
  assert.equal(c.body, "火星");
  // 命宫在丑（index 11），身宫同在丑，阳男大限顺行：丑(6-15) → 寅(16-25) → 卯(26-35)
  assert.equal(c.palaces[c.mingPalaceIndex].earthlyBranch, "丑");
  assert.equal(c.bodyPalaceIndex, c.mingPalaceIndex);
  assert.deepEqual(c.palaces[11].decadal.range, [6, 15]);
  assert.deepEqual(c.palaces[0].decadal.range, [16, 25]);
  assert.deepEqual(c.palaces[1].decadal.range, [26, 35]);

  // 经典格局应命中「空宫借日月格」
  const patterns = detectClassicPatterns(c);
  assert.ok(patterns.some((p) => p.id === "jie-riyue"));
});

test("golden case 2: 阳男/阴女顺行 vs 阴男/阳女逆行大限方向核对", () => {
  // 1992 壬申年（阳年）：女命为阳女 → 逆行
  const yangFemale = computeFullZiwei({
    calendar: "solar",
    date: "1992-03-22",
    hour: 8,
    minute: 0,
    gender: "女",
    useTrueSolarTime: false,
  });
  assertStarConservation(yangFemale);
  const mingIdx = yangFemale.mingPalaceIndex;
  const prevIdx = (mingIdx + 11) % 12;
  const nextIdx = (mingIdx + 1) % 12;
  // 逆行：前一个地支宫（mingIdx - 1）应是第二大限（比命宫大限大 10 岁）
  assert.equal(
    yangFemale.palaces[prevIdx].decadal.range[0],
    yangFemale.palaces[mingIdx].decadal.range[0] + 10,
  );
  assert.notEqual(
    yangFemale.palaces[nextIdx].decadal.range[0],
    yangFemale.palaces[mingIdx].decadal.range[0] + 10,
  );

  // 1995 乙亥年（阴年）：女命为阴女 → 顺行；男命为阴男 → 逆行
  const yinFemale = computeFullZiwei({
    calendar: "solar",
    date: "1995-07-10",
    hour: 10,
    minute: 0,
    gender: "女",
    useTrueSolarTime: false,
  });
  assertStarConservation(yinFemale);
  const yfm = yinFemale.mingPalaceIndex;
  assert.equal(
    yinFemale.palaces[(yfm + 1) % 12].decadal.range[0],
    yinFemale.palaces[yfm].decadal.range[0] + 10,
  );
});

test("golden case 3: 晚子时（23:30）dayDivide forward vs current 边界核对", () => {
  const forward = computeFullZiwei({
    calendar: "solar",
    date: "1995-11-12",
    hour: 23,
    minute: 30,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { dayDivide: "forward" },
  });
  const current = computeFullZiwei({
    calendar: "solar",
    date: "1995-11-12",
    hour: 23,
    minute: 30,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { dayDivide: "current" },
  });
  assertStarConservation(forward);
  assertStarConservation(current);
  assert.equal(forward.shichen, "晚子时");
  assert.equal(current.shichen, "晚子时");
  // forward（算次日）与 current（算当日）在日柱或紫微安星上应体现差异
  assert.notEqual(
    JSON.stringify(forward.palaces.map((p) => p.majorStars.map((s) => s.name))),
    JSON.stringify(current.palaces.map((p) => p.majorStars.map((s) => s.name))),
  );
});

test("golden case 4: 立春换年（yearDivide exact vs normal）2000-02-04 边界核对", () => {
  // 2000-02-04 尚未过正月初一（2000年春节是 2月5日），但 2000年立春是 2月4日 20:40；
  // 2000-02-04 22:00：按立春换年（exact）已入庚辰年，按春节换年（normal）仍为己卯年！
  const normal = computeFullZiwei({
    calendar: "solar",
    date: "2000-02-04",
    hour: 22,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { yearDivide: "normal" },
  });
  const exact = computeFullZiwei({
    calendar: "solar",
    date: "2000-02-04",
    hour: 22,
    minute: 0,
    gender: "男",
    useTrueSolarTime: false,
    schoolConfig: { yearDivide: "exact" },
  });
  assertStarConservation(normal);
  assertStarConservation(exact);
  assert.ok(normal.bazi.startsWith("己卯"), `expected normal 己卯, got ${normal.bazi}`);
  assert.ok(exact.bazi.startsWith("庚辰"), `expected exact 庚辰, got ${exact.bazi}`);
});

test("golden case 5: 农历闰月边界（2020 闰四月十五 vs 四月十五）", () => {
  const nonLeap = computeFullZiwei({
    calendar: "lunar",
    date: "2020-04-15",
    isLeapMonth: false,
    hour: 12,
    minute: 0,
    gender: "女",
    useTrueSolarTime: false,
  });
  const leap = computeFullZiwei({
    calendar: "lunar",
    date: "2020-04-15",
    isLeapMonth: true,
    hour: 12,
    minute: 0,
    gender: "女",
    useTrueSolarTime: false,
  });
  assertStarConservation(nonLeap);
  assertStarConservation(leap);
  assert.notEqual(nonLeap.solarDate, leap.solarDate);
});

test("golden case 6: 乌鲁木齐真太阳时跨两时辰修正核对", () => {
  const urumqi = findCity("乌鲁木齐");
  assert.ok(urumqi);
  // 北京时间 12:00 在乌鲁木齐（87.62°E）真太阳时约为 09:50（巳时而非午时）
  const c = computeFullZiwei({
    calendar: "solar",
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男",
    useTrueSolarTime: true,
    cityName: urumqi.name,
    longitude: urumqi.longitude,
    tzOffset: urumqi.tzOffset,
  });
  assertStarConservation(c);
  assert.ok(c.trueSolar && c.trueSolar.totalOffsetMin < -120);
  assert.equal(c.shichen, "巳时");
});

test("golden case 7: 四大流派全部 10 天干四化矩阵完整性与差异核对", () => {
  const stems: HeavenlyStem[] = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
  const schools: SchoolId[] = ["default", "zhongzhou", "feixing", "guben"];
  for (const s of schools) {
    const tbl = mutagenTableForSchool(s);
    for (const stem of stems) {
      assert.equal(tbl[stem].length, 4, `${s} ${stem} must have 4 mutagens`);
      assert.equal(new Set(tbl[stem]).size, 4, `${s} ${stem} stars must be distinct`);
    }
  }
  assert.deepEqual(mutagenTableForSchool("default").庚, ["太阳", "武曲", "太阴", "天同"]);
  assert.deepEqual(mutagenTableForSchool("zhongzhou").庚, ["太阳", "武曲", "天府", "天同"]);
  assert.deepEqual(mutagenTableForSchool("zhongzhou").壬, ["天梁", "紫微", "天府", "武曲"]);
  assert.deepEqual(mutagenTableForSchool("feixing").庚, ["太阳", "武曲", "天同", "太阴"]);
  assert.deepEqual(mutagenTableForSchool("guben").庚, ["太阳", "武曲", "天府", "天同"]);
});

test("golden case 8: 跨年流年四化与五层运限一致性校验", () => {
  const input = {
    calendar: "solar" as const,
    date: "1990-08-16",
    hour: 12,
    minute: 0,
    gender: "男" as const,
    useTrueSolarTime: false,
    schoolConfig: { school: "default" as const },
  };
  // 2026 丙午年：丙干四化必为 天同(禄)、天机(权)、文昌(科)、廉贞(忌)
  const h2026 = computeFullHoroscope(input, "2026-08-16", 12);
  assert.equal(h2026.yearly.heavenlyStem, "丙");
  assert.equal(h2026.yearly.earthlyBranch, "午");
  assert.deepEqual(h2026.yearly.mutagen, ["天同", "天机", "文昌", "廉贞"]);

  // 2027 丁未年：丁干四化必为 太阴(禄)、天同(权)、天机(科)、巨门(忌)
  const h2027 = computeFullHoroscope(input, "2027-08-16", 12);
  assert.equal(h2027.yearly.heavenlyStem, "丁");
  assert.equal(h2027.yearly.earthlyBranch, "未");
  assert.deepEqual(h2027.yearly.mutagen, ["太阴", "天同", "天机", "巨门"]);
});
