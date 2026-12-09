// 从自然语言对话中静默识别生辰信息（公历/农历、中文数字/8位简写、时辰/钟点、性别、出生城市），
// 支持单句完整输入、多轮逐步补齐，以及对话中提到「对象/伴侣/另一半/合伙人」时自动识别第二人用于合盘。
import type { Gender, ZiweiProfileInput } from "./engine";
import { CITY_PRESETS } from "./solar-time";

const SHICHEN_HOUR: Record<string, number> = {
  子: 0, 丑: 2, 寅: 4, 卯: 6, 辰: 8, 巳: 10,
  午: 12, 未: 14, 申: 16, 酉: 18, 戌: 20, 亥: 22,
};

const PARTNER_RE = /(对象|伴侣|另一半|男友|男朋友|女友|女朋友|老公|老婆|丈夫|妻子|未婚夫|未婚妻|暧昧对象|喜欢的人|前任|合伙人|搭档|合盘|合不合)/;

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

function cnDigitToNum(raw: string): number {
  const map: Record<string, number> = {
    "〇": 0, "零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
    "五": 5, "六": 6, "七": 7, "八": 8, "九": 9,
    "正": 1, "冬": 11, "腊": 12,
  };
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === "十") return 10;
  if (raw === "廿" || raw === "二十") return 20;
  if (raw === "三十" || raw === "卅") return 30;
  if (raw.startsWith("初")) return map[raw.slice(1)] ?? NaN;
  if (raw.startsWith("廿")) return 20 + (map[raw.slice(1)] ?? 0);
  if (raw.startsWith("十")) return 10 + (map[raw.slice(1)] ?? 0);
  if (raw.includes("十")) {
    const [a, b] = raw.split("十");
    return (map[a] ?? 1) * 10 + (b ? (map[b] ?? 0) : 0);
  }
  return map[raw] ?? NaN;
}

/**
 * 把常见中文口语日期/时间数字温和转换成阿拉伯数字，方便统一解析：
 * 如「九二年五月二十号下午三点半」→「92年5月20号下午3点半」
 */
function normalizeChineseNumbers(input: string): string {
  let s = input;
  // 4位或2位中文年份（一九九二年 / 九二年）
  s = s.replace(/([〇零一二三四五六七八九]{4}|[〇零一二三四五六七八九]{2})(?=年)/g, (m) => {
    const dmap: Record<string, string> = {
      "〇": "0", "零": "0", "一": "1", "二": "2", "三": "3", "四": "4",
      "五": "5", "六": "6", "七": "7", "八": "8", "九": "9",
    };
    return [...m].map((ch) => dmap[ch] ?? ch).join("");
  });
  // 中文月份（正月/腊月/十二月/五月）
  s = s.replace(/(正|冬|腊|十[一二]|[一二三四五六七八九十])(?=月)/g, (m) => {
    const n = cnDigitToNum(m);
    return Number.isFinite(n) ? String(n) : m;
  });
  // 中文日期（初五/十五/廿三/二十二日/号）
  s = s.replace(/(初[一二三四五六七八九十]|廿[一二三四五六七八九]|二十[一二三四五六七八九]?|三十[一]?|十[一二三四五六七八九]?|[一二三四五六七八九])(?=[日号])/g, (m) => {
    const n = cnDigitToNum(m);
    return Number.isFinite(n) ? String(n) : m;
  });
  // 农历「五月二十」省略「日/号」的情况
  s = s.replace(/(月)(初[一二三四五六七八九十]|廿[一二三四五六七八九]|二十[一二三四五六七八九]?|三十[一]?|十[一二三四五六七八九]?)/g, (_m, sep: string, d: string) => {
    const n = cnDigitToNum(d);
    return Number.isFinite(n) ? `${sep}${n}日` : `${sep}${d}`;
  });
  // 中文钟点（早上八点半 / 下午两点 / 晚上十一点）
  s = s.replace(/(凌晨|半夜|深夜|清早|早晨|早上|早|上午|中午|正午|下午|傍晚|晚上|晚|夜里)?\s*(二十[一二三]?|十[一二三四五六七八九]?|[一二两三四五六七八九])(?=[点時时])/g, (_m, period: string | undefined, h: string) => {
    const n = cnDigitToNum(h);
    return Number.isFinite(n) ? `${period ?? ""}${n}` : `${period ?? ""}${h}`;
  });
  return s;
}

function normalizeYear(raw: string): number {
  const n = Number(raw);
  if (raw.length === 4) return n;
  return n >= 30 ? 1900 + n : 2000 + n;
}

function extractDatePart(raw: string): { date: string; calendar: "solar" | "lunar" } | null {
  const s = normalizeChineseNumbers(raw);
  const full = s.match(/(19\d{2}|20[0-2]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/);
  const compact8 = !full
    ? s.match(/(?:^|[^\d])(19\d{2}|20[0-2]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)/)
    : null;
  const shortYear = !full && !compact8
    ? s.match(/(?:^|[^\d])(\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/)
    : null;
  const m = full ?? compact8 ?? shortYear;
  if (!m) return null;

  const year = normalizeYear(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1900 || year > 2029 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const calendar: "solar" | "lunar" = /农历|阴历|初[一二三四五六七八九十]|正月|腊月|廿/.test(raw)
    ? "lunar"
    : "solar";
  return { date: `${year}-${pad2(month)}-${pad2(day)}`, calendar };
}

function extractTimePart(raw: string): { hour: number; minute: number } | null {
  const s = normalizeChineseNumbers(raw);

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
 * 跨多轮用户消息累积拼出完整生辰，并支持：
 * 1) 继承记忆中的本人初始生辰（initialSelf）；
 * 2) 当对话里已有本人命盘，且用户提到对象/伴侣/合伙人的生辰时，自动识别为 partner 用于合盘，不覆盖本人命盘！
 */
export function extractBirthFromConversation(
  userTexts: string[],
  initialSelf?: ParsedBirthHint | null,
): {
  complete: ParsedBirthHint | null;
  partner: ParsedBirthHint | null;
  partial: PartialBirthState;
} {
  let state: PartialBirthState = initialSelf
    ? {
        date: initialSelf.date,
        calendar: initialSelf.calendar,
        hour: initialSelf.hour,
        minute: initialSelf.minute,
        gender: initialSelf.gender,
        cityName: initialSelf.cityName,
        longitude: initialSelf.longitude,
        tzOffset: initialSelf.tzOffset,
      }
    : {};
  let partner: ParsedBirthHint | null = null;

  for (const raw of userTexts) {
    const s = raw.trim();
    if (!s) continue;

    const datePart = extractDatePart(s);
    const timePart = extractTimePart(s);
    const genderPart = extractGenderPart(s);
    const city = extractCityPart(s);

    const selfAlreadyComplete = Boolean(state.date && typeof state.hour === "number" && state.gender);

    // 若本人已完整起盘，且这句带有另一人的完整生辰 + 伴侣/合盘语境，识别为合盘对象而不覆盖本人
    if (
      selfAlreadyComplete &&
      datePart &&
      datePart.date !== state.date &&
      PARTNER_RE.test(s) &&
      (timePart || genderPart)
    ) {
      partner = {
        date: datePart.date,
        calendar: datePart.calendar,
        hour: timePart?.hour ?? 12,
        minute: timePart?.minute ?? 0,
        gender: genderPart ?? (state.gender === "女" ? "男" : "女"),
        hasTime: Boolean(timePart),
        hasGender: Boolean(genderPart),
        ...(city ? { cityName: city.name, longitude: city.longitude, tzOffset: city.tzOffset } : {}),
      };
      continue;
    }

    if (datePart) {
      if (timePart || genderPart || !state.date) {
        if (state.date && state.date !== datePart.date && (timePart || genderPart)) {
          state = {};
          partner = null;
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
      partner,
      partial: state,
    };
  }

  return { complete: null, partner, partial: state };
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
