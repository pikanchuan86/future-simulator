// 从用户自然语言提问中自动提取公历生辰（如 "1990年8月16日中午12点男" / "1995-05-20 10:30 女"），
// 让用户不填表也能直接对话排盘，同时保持底层 100% 确定性计算。
import type { Gender, ZiweiProfileInput } from "./engine";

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
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseBirthFromText(text: string): ParsedBirthHint | null {
  const s = text.trim();
  if (!s) return null;

  // 匹配公历/农历年月日：1990年8月16日 / 1990-08-16 / 1990/8/16 / 1990.8.16
  const dateMatch = s.match(/(19\d{2}|20[0-2]\d)\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/);
  if (!dateMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const calendar: "solar" | "lunar" = /农历|阴历/.test(s) ? "lunar" : "solar";

  // 匹配时间：HH:MM / 早上8点 / 下午3点半 / 晚上10点 / 午时
  let hour = 12;
  let minute = 0;
  let foundTime = false;

  const colonTime = s.match(/(?:^|[^\d])([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?!\d)/);
  const cnHour = s.match(/(凌晨|早上|上午|中午|下午|傍晚|晚上|夜里)?\s*([01]?\d|2[0-3])\s*[点时](?:\s*(半|([0-5]?\d)\s*分?))?/);
  const shichenMatch = s.match(/(早子|晚子|[子丑寅卯辰巳午未申酉戌亥])时/);

  if (colonTime) {
    hour = Number(colonTime[1]);
    minute = Number(colonTime[2]);
    foundTime = true;
  } else if (cnHour) {
    const period = cnHour[1] || "";
    let h = Number(cnHour[2]);
    if (/下午|傍晚|晚上|夜里/.test(period) && h < 12) h += 12;
    if (period === "凌晨" && h === 12) h = 0;
    hour = Math.max(0, Math.min(23, h));
    if (cnHour[3] === "半") minute = 30;
    else if (cnHour[4]) minute = Number(cnHour[4]);
    foundTime = true;
  } else if (shichenMatch) {
    const sc = shichenMatch[1];
    hour = sc === "晚子" ? 23 : sc === "早子" ? 0 : (SHICHEN_HOUR[sc] ?? 12);
    foundTime = true;
  }

  // 没有出现性别且没有出现明确时间时，避免把普通日期讨论误判成生辰
  const hasFemale = /女命|女生|女性|我是女|(?<![男女])女(?![友朋友儿人神性子])/.test(s);
  const hasMale = /男命|男生|男性|我是男|(?<![男女])男(?![友朋友儿人性子])/.test(s);
  if (!foundTime && !hasFemale && !hasMale) return null;

  const gender: Gender = hasFemale && !hasMale ? "女" : "男";
  return {
    date: `${year}-${pad2(month)}-${pad2(day)}`,
    hour,
    minute,
    gender,
    calendar,
  };
}

export function birthHintToInput(hint: ParsedBirthHint): ZiweiProfileInput {
  return {
    name: `${hint.date} ${hint.gender}命`,
    calendar: hint.calendar,
    date: hint.date,
    hour: hint.hour,
    minute: hint.minute,
    gender: hint.gender,
    useTrueSolarTime: false,
  };
}
