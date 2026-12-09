// 离线真太阳时（True Solar Time）换算与常用城市经度表。
// 采用 Spencer (1971) 均时差（Equation of Time）公式 + 经度时差，零外网依赖。

export type CityPreset = {
  name: string;
  province: string;
  longitude: number; // 东经为正，西经为负
  tzOffset: number; // 标准时区（小时），如北京时间为 8
};

export const CITY_PRESETS: CityPreset[] = [
  { name: "北京", province: "北京", longitude: 116.4074, tzOffset: 8 },
  { name: "上海", province: "上海", longitude: 121.4737, tzOffset: 8 },
  { name: "广州", province: "广东", longitude: 113.2644, tzOffset: 8 },
  { name: "深圳", province: "广东", longitude: 114.0579, tzOffset: 8 },
  { name: "杭州", province: "浙江", longitude: 120.1551, tzOffset: 8 },
  { name: "南京", province: "江苏", longitude: 118.7969, tzOffset: 8 },
  { name: "苏州", province: "江苏", longitude: 120.5853, tzOffset: 8 },
  { name: "成都", province: "四川", longitude: 104.0665, tzOffset: 8 },
  { name: "重庆", province: "重庆", longitude: 106.5516, tzOffset: 8 },
  { name: "武汉", province: "湖北", longitude: 114.3055, tzOffset: 8 },
  { name: "西安", province: "陕西", longitude: 108.9398, tzOffset: 8 },
  { name: "天津", province: "天津", longitude: 117.2009, tzOffset: 8 },
  { name: "郑州", province: "河南", longitude: 113.6254, tzOffset: 8 },
  { name: "长沙", province: "湖南", longitude: 112.9388, tzOffset: 8 },
  { name: "青岛", province: "山东", longitude: 120.3826, tzOffset: 8 },
  { name: "济南", province: "山东", longitude: 117.1201, tzOffset: 8 },
  { name: "沈阳", province: "辽宁", longitude: 123.4315, tzOffset: 8 },
  { name: "大连", province: "辽宁", longitude: 121.6147, tzOffset: 8 },
  { name: "长春", province: "吉林", longitude: 125.3235, tzOffset: 8 },
  { name: "哈尔滨", province: "黑龙江", longitude: 126.5349, tzOffset: 8 },
  { name: "福州", province: "福建", longitude: 119.2965, tzOffset: 8 },
  { name: "厦门", province: "福建", longitude: 118.0894, tzOffset: 8 },
  { name: "合肥", province: "安徽", longitude: 117.2272, tzOffset: 8 },
  { name: "南昌", province: "江西", longitude: 115.8582, tzOffset: 8 },
  { name: "太原", province: "山西", longitude: 112.5489, tzOffset: 8 },
  { name: "石家庄", province: "河北", longitude: 114.5149, tzOffset: 8 },
  { name: "昆明", province: "云南", longitude: 102.8329, tzOffset: 8 },
  { name: "贵阳", province: "贵州", longitude: 106.6302, tzOffset: 8 },
  { name: "南宁", province: "广西", longitude: 108.3661, tzOffset: 8 },
  { name: "海口", province: "海南", longitude: 110.1983, tzOffset: 8 },
  { name: "兰州", province: "甘肃", longitude: 103.8343, tzOffset: 8 },
  { name: "西宁", province: "青海", longitude: 101.7782, tzOffset: 8 },
  { name: "银川", province: "宁夏", longitude: 106.2309, tzOffset: 8 },
  { name: "呼和浩特", province: "内蒙古", longitude: 111.7492, tzOffset: 8 },
  { name: "乌鲁木齐", province: "新疆", longitude: 87.6168, tzOffset: 8 },
  { name: "拉萨", province: "西藏", longitude: 91.1172, tzOffset: 8 },
  { name: "台北", province: "台湾", longitude: 121.5654, tzOffset: 8 },
  { name: "香港", province: "香港", longitude: 114.1694, tzOffset: 8 },
  { name: "澳门", province: "澳门", longitude: 113.5439, tzOffset: 8 },
  { name: "新加坡", province: "海外", longitude: 103.8198, tzOffset: 8 },
  { name: "东京", province: "海外", longitude: 139.6917, tzOffset: 9 },
  { name: "首尔", province: "海外", longitude: 126.978, tzOffset: 9 },
  { name: "伦敦", province: "海外", longitude: -0.1276, tzOffset: 0 },
  { name: "纽约", province: "海外", longitude: -74.006, tzOffset: -5 },
  { name: "洛杉矶", province: "海外", longitude: -118.2437, tzOffset: -8 },
  { name: "旧金山", province: "海外", longitude: -122.4194, tzOffset: -8 },
  { name: "悉尼", province: "海外", longitude: 151.2093, tzOffset: 10 },
];

export type TrueSolarResult = {
  solarDate: string; // YYYY-MM-DD (修正后)
  hour: number; // 0-23
  minute: number; // 0-59
  longitudeOffsetMin: number; // 经度时差（分钟）
  eotMin: number; // 均时差（分钟）
  totalOffsetMin: number; // 总偏移（分钟）
  dayShift: -1 | 0 | 1; // 是否跨日
  formattedTime: string; // HH:MM
};

function dayOfYear(year: number, month: number, day: number): number {
  const start = Date.UTC(year, 0, 0);
  const current = Date.UTC(year, month - 1, day);
  return Math.floor((current - start) / 86_400_000);
}

/**
 * Spencer (1971) 均时差公式（单位：分钟），全年误差约 ±15 秒。
 */
export function equationOfTimeMinutes(year: number, month: number, day: number): number {
  const n = dayOfYear(year, month, day);
  const b = (2 * Math.PI * (n - 1)) / 365;
  return (
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(b) -
      0.032077 * Math.sin(b) -
      0.014615 * Math.cos(2 * b) -
      0.040849 * Math.sin(2 * b))
  );
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * 将平太阳时（钟表标准时间）换算为当地真太阳时。
 * @param solarDate YYYY-MM-DD
 * @param hour 0-23
 * @param minute 0-59
 * @param longitude 出生城市经度（东经为正）
 * @param tzOffset 时区偏移小时（北京时间 = 8，中央经线 120°E）
 */
export function toTrueSolarTime(
  solarDate: string,
  hour: number,
  minute: number,
  longitude: number,
  tzOffset = 8,
): TrueSolarResult {
  const [y, m, d] = solarDate.split("-").map(Number);
  const standardMeridian = tzOffset * 15;
  const longitudeOffsetMin = (longitude - standardMeridian) * 4;
  const eotMin = equationOfTimeMinutes(y, m, d);
  const totalOffsetMin = Math.round(longitudeOffsetMin + eotMin);

  const baseMs = Date.UTC(y, m - 1, d, hour, minute, 0);
  const adjusted = new Date(baseMs + totalOffsetMin * 60_000);

  const adjY = adjusted.getUTCFullYear();
  const adjM = adjusted.getUTCMonth() + 1;
  const adjD = adjusted.getUTCDate();
  const adjH = adjusted.getUTCHours();
  const adjMin = adjusted.getUTCMinutes();

  const origDayMs = Date.UTC(y, m - 1, d);
  const adjDayMs = Date.UTC(adjY, adjM - 1, adjD);
  const dayShift = (adjDayMs > origDayMs ? 1 : adjDayMs < origDayMs ? -1 : 0) as -1 | 0 | 1;

  return {
    solarDate: `${adjY}-${pad2(adjM)}-${pad2(adjD)}`,
    hour: adjH,
    minute: adjMin,
    longitudeOffsetMin: Math.round(longitudeOffsetMin * 10) / 10,
    eotMin: Math.round(eotMin * 10) / 10,
    totalOffsetMin,
    dayShift,
    formattedTime: `${pad2(adjH)}:${pad2(adjMin)}`,
  };
}

export function findCity(query: string): CityPreset | undefined {
  const q = query.trim();
  if (!q) return undefined;
  return CITY_PRESETS.find((c) => c.name === q || q.includes(c.name));
}
