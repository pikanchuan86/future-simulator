// 从自然语言对话中静默识别生辰信息（公历/农历、时辰/钟点、性别、出生城市），
// 支持单句完整输入，也支持多轮对话逐步补齐（例如先说年月日，下一句补时辰或城市）。
import type { Gender, ZiweiProfileInput } from "./engine";
import { CITY_PRESETS } from "./solar-time";

const SHICHEN_HOUR: Record<string, number> = {
  子: 0, 丑: 2, 寅: 4, 卯: 6, 辰: 8, 巳: 10,
  午: 12, 未: 14, 申: 16, 酉: 18, 戌: 20, 亥: 22,
};

export type ParsedBirthHint = {
  date: string; // YYYY-MM-DD
  hour: number;
  minute: number;
  gender: Gender;
  calendar: "solar" | "lunar";
  hasTime: boolean;
  hasGender: boolean;
  cityName?: string;
  longitude?: number;
  tzOffset?: number;
};

export type PartialBirthState = {
  date?: string;
  calendar?: "solar" | "lunar";
  hour?: number;
  minute?: number;
  gender?: Gender;
  cityName?: string;
  longitude?: number;
  tzOffset?: number;
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function normalizeYear(raw: string): number {
  const n = Number(raw);
  if (raw.length === 4) return n;
  return n >= 30 ? 1900 + n : 2000 + n;
}

function extractDatePart(s: string): { date: string; calendar: "solar" | "lunar" } | null {
  const full = s.match(/(19\d{2}|20[0-2]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/);
  const shortYear = !full
    ? s.match(/(?:^|[^\d])(\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/)
    : null;
  const m = full ?? shortYear;
  if (!m) return null;

  const year = normalizeYear(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2029 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const calendar: "solar" | "lunar" = /农历|阴历/.test(s) ? "lunar" : "solar";
  return { date: `${year}-${pad2(month)}-${pad2(day)}`, calendar };
}

function extractTimePart(s: string): { hour: number; minute: number } | null {
  const colonTime = s.match(/(?:^|[^\d])([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?!\d)/);
  if (colonTime) {
    return { hour: Number(colonTime[1]), minute: Number(colonTime[2]) };
  }

  const cnHour = s.match(
    /(凌晨|半夜|深夜|清早|早晨|早上|早|上午|中午|正午|下午|傍晚|晚上|晚|夜里)?\s*([01]?\d|2[0-3])\s*[点時时](?:\s*(半|([0-5]?\d)\s*分?))?/,
  );
  if (cnHour) {
    const period = cnHour[1] || "";
    let h = Number(cnHour[2]);
    if (/下午|傍晚|晚上|晚|夜里/.test(period) && h < 12) h += 12;
    if (/凌晨|半夜/.test(period) && h === 12) h = 0;
    const hour = Math.max(0, Math.min(23, h));
    const minute = cnHour[3] === "半" ? 30 : cnHour[4] ? Number(cnHour[4]) : 0;
    return { hour, minute };
  }

  const shichenMatch = s.match(/(早子|晚子|[子丑寅卯辰巳午未申酉戌亥])时/);
  if (shichenMatch) {
    const sc = shichenMatch[1];
    const hour = sc === "晚子" ? 23 : sc === "早子" ? 0 : (SHICHEN_HOUR[sc] ?? 12);
    return { hour, minute: 0 };
  }

  // 模糊时段兜底（当用户只说“中午生的”、“半夜生的”）
  if (/正午|中午/.test(s)) return { hour: 12, minute: 0 };
  if (/凌晨|半夜/.test(s)) return { hour: 1, minute: 0 };

  return null;
}

function extractGenderPart(s: string): Gender | null {
  const hasFemale = /女命|女生|女性|姑娘|小姐姐|我是女|(?<![男女])女(?![友朋友儿人神性子])/.test(s);
  const hasMale = /男命|男生|男性|小伙|我是男|(?<![男女])男(?![友朋友儿人性子])/.test(s);
  if (hasFemale && !hasMale) return "女";
  if (hasMale && !hasFemale) return "男";
  return null;
}

function extractCityPart(s: string) {
  for (const city of CITY_PRESETS) {
    if (s.includes(city.name)) return city;
  }
  return null;
}

export function parseBirthFromText(text: string): ParsedBirthHint | null {
  const s = text.trim();
  if (!s) return null;

  const datePart = extractDatePart(s);
  if (!datePart) return null;

  const timePart = extractTimePart(s);
  const genderPart = extractGenderPart(s);
  // 避免把普通日期讨论误判为生辰：必须同时包含时间或性别至少一项
  if (!timePart && !genderPart) return null;

  const city = extractCityPart(s);
  return {
    date: datePart.date,
    calendar: datePart.calendar,
    hour: timePart?.hour ?? 12,
    minute: timePart?.minute ?? 0,
    gender: genderPart ?? "男",
    hasTime: Boolean(timePart),
    hasGender: Boolean(genderPart),
    ...(city ? { cityName: city.name, longitude: city.longitude, tzOffset: city.tzOffset } : {}),
  };
}

/**
 * 跨多轮用户消息累积拼出完整生辰（例如第 1 轮说了 1992年3月22日女，第 2 轮补充「早上8点 成都」）。
 * 若新一轮给出了新的完整年月日，则视为换人重新排盘。
 */
export function extractBirthFromConversation(userTexts: string[]): {
  complete: ParsedBirthHint | null;
  partial: PartialBirthState;
} {
  let state: PartialBirthState = {};

  for (const raw of userTexts) {
    const s = raw.trim();
    if (!s) continue;

    const datePart = extractDatePart(s);
    const timePart = extractTimePart(s);
    const genderPart = extractGenderPart(s);
    const city = extractCityPart(s);

    if (datePart) {
      // 如果提到新日期且含时间或性别（或之前尚无日期），重置/更新日期
      if (timePart || genderPart || !state.date) {
        if (state.date && state.date !== datePart.date && (timePart || genderPart)) {
          state = {};
        }
        state.date = datePart.date;
        state.calendar = datePart.calendar;
      }
    }

    if (timePart) {
      state.hour = timePart.hour;
      state.minute = timePart.minute;
    }
    if (genderPart) {
      state.gender = genderPart;
    }
    if (city) {
      state.cityName = city.name;
      state.longitude = city.longitude;
      state.tzOffset = city.tzOffset;
    }
  }

  const hasDate = Boolean(state.date);
  const hasTime = typeof state.hour === "number";
  const hasGender = Boolean(state.gender);

  if (hasDate && hasTime && hasGender) {
    return {
      complete: {
        date: state.date!,
        calendar: state.calendar ?? "solar",
        hour: state.hour!,
        minute: state.minute ?? 0,
        gender: state.gender!,
        hasTime: true,
        hasGender: true,
        ...(state.cityName
          ? { cityName: state.cityName, longitude: state.longitude, tzOffset: state.tzOffset }
          : {}),
      },
      partial: state,
    };
  }

  return { complete: null, partial: state };
}

export function birthHintToInput(hint: ParsedBirthHint): ZiweiProfileInput {
  return {
    name: `${hint.date} ${hint.gender}命`,
    calendar: hint.calendar,
    date: hint.date,
    hour: hint.hour,
    minute: hint.minute,
    gender: hint.gender,
    cityName: hint.cityName,
    longitude: hint.longitude,
    tzOffset: hint.tzOffset,
    useTrueSolarTime: Boolean(hint.cityName && typeof hint.longitude === "number"),
  };
}
