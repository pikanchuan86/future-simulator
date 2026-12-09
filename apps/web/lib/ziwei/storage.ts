// 多命盘档案库与断事应验复盘本地存储（支持按登录账号 owner 隔离，匿名本机离线可用）。
import type { HoroscopeLayer, ZiweiProfileInput } from "./engine";
import { DEFAULT_SCHOOL_CONFIG, type SchoolConfig } from "./schools";

export type SavedZiweiProfile = ZiweiProfileInput & {
  id: string;
  name: string;
  tag: "本人" | "家人" | "伴侣" | "合伙" | "案例";
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export type ZiweiVerificationNote = {
  id: string;
  profileId: string;
  profileName: string;
  palaceName: string;
  layer: HoroscopeLayer;
  targetDate: string;
  claim: string; // AI 或用户记录的断语/判断
  dueDate: string; // 复盘日期 YYYY-MM-DD
  verdict: "pending" | "hit" | "partial" | "miss";
  realityNote?: string;
  createdAt: string;
};

const PROFILES_KEY_PREFIX = "jl_ziwei_profiles_v1:";
const NOTES_KEY_PREFIX = "jl_ziwei_verifications_v1:";
const SCHOOL_KEY = "jl_ziwei_school_v1";
const THEME_KEY = "jl_ziwei_theme_v1";

export type AstrolabeTheme = "xuan" | "ink";

function ownerSuffix(ownerId: string | null | undefined): string {
  return ownerId ? `u:${ownerId}` : "anon";
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const SAMPLE_PROFILE: SavedZiweiProfile = {
  id: "sample-1990-08-16",
  name: "示例命盘（可修改）",
  tag: "本人",
  calendar: "solar",
  date: "1990-08-16",
  isLeapMonth: false,
  hour: 12,
  minute: 0,
  gender: "男",
  useTrueSolarTime: true,
  cityName: "北京",
  longitude: 116.4074,
  tzOffset: 8,
  notes: "默认演示盘：点击左侧任意宫位看三方四正与飞星，拖动底部时间轴切换流年/流月。",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

export function loadProfiles(ownerId?: string | null): SavedZiweiProfile[] {
  if (typeof window === "undefined") return [SAMPLE_PROFILE];
  const key = PROFILES_KEY_PREFIX + ownerSuffix(ownerId);
  const parsed = safeJsonParse<SavedZiweiProfile[]>(window.localStorage.getItem(key), []);
  return Array.isArray(parsed) && parsed.length > 0 ? parsed : [SAMPLE_PROFILE];
}

export function saveProfiles(profiles: SavedZiweiProfile[], ownerId?: string | null): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(
      PROFILES_KEY_PREFIX + ownerSuffix(ownerId),
      JSON.stringify(profiles),
    );
    return true;
  } catch {
    return false;
  }
}

export function loadVerificationNotes(ownerId?: string | null): ZiweiVerificationNote[] {
  if (typeof window === "undefined") return [];
  const key = NOTES_KEY_PREFIX + ownerSuffix(ownerId);
  const parsed = safeJsonParse<ZiweiVerificationNote[]>(window.localStorage.getItem(key), []);
  return Array.isArray(parsed) ? parsed : [];
}

export function saveVerificationNotes(
  notes: ZiweiVerificationNote[],
  ownerId?: string | null,
): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(
      NOTES_KEY_PREFIX + ownerSuffix(ownerId),
      JSON.stringify(notes),
    );
    return true;
  } catch {
    return false;
  }
}

export function loadSchoolConfig(): SchoolConfig {
  if (typeof window === "undefined") return DEFAULT_SCHOOL_CONFIG;
  const parsed = safeJsonParse<Partial<SchoolConfig>>(window.localStorage.getItem(SCHOOL_KEY), {});
  return { ...DEFAULT_SCHOOL_CONFIG, ...parsed };
}

export function saveSchoolConfig(cfg: SchoolConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SCHOOL_KEY, JSON.stringify(cfg));
  } catch {
    // ignore quota errors
  }
}

export function loadAstrolabeTheme(): AstrolabeTheme {
  if (typeof window === "undefined") return "xuan";
  const raw = window.localStorage.getItem(THEME_KEY);
  return raw === "ink" ? "ink" : "xuan";
}

export function saveAstrolabeTheme(theme: AstrolabeTheme): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore quota errors
  }
}
