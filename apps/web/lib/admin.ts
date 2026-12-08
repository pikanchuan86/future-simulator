import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { questionKind } from "./question";

export const ADMIN_COOKIE = "jl_admin";
const ADMIN_MAX_AGE = 60 * 60 * 12;

type TableCount = { label: string; value: number | null; error?: string };
export type AdminConversation = { id: string; user_id: string | null; title: string | null; updated_at: string | null };
export type AdminMessage = {
  id?: string; user_id: string | null; conversation_id: string | null; role: string | null;
  content: string | null; model: string | null; persona: string | null; created_at: string | null; kind?: string;
};
export type AdminChart = { user_id: string | null; system: string | null; updated_at: string | null };
export type AdminHermesRun = {
  request_id?: string; session_id?: string | null; conversation_id?: string | null; started_at?: string;
  intent?: string; model?: string; provider?: string; status?: string; duration_ms?: number | null;
  first_text_ms?: number | null; tool_calls?: number; structured?: boolean; error?: string;
};
type AdminProductEvent = {
  event_name: string | null; anonymous_id: string | null; session_id: string | null; user_id: string | null;
  path: string | null; metadata: Record<string, unknown> | null; occurred_at: string | null;
};
export type AdminSession = {
  session_id: string; anonymous_id: string | null; user_id: string | null; first_seen: string; last_seen: string;
  event_count: number; question_count: number; completed_count: number; last_event: string; last_path: string; modes: string[];
};
export type AdminDashboard = {
  generatedAt: string; counts: TableCount[]; activeUsers7d: number; activeUsers24h: number;
  authUsers: Pick<User, "id" | "email" | "created_at" | "last_sign_in_at">[];
  recentConversations: AdminConversation[]; recentMessages: AdminMessage[]; recentCharts: AdminChart[];
  messageKindCounts: Record<string, number>; dailyMessages: { date: string; count: number }[];
  eventCounts: Record<string, number>; feedback: { helpful: number; needsWork: number };
  uniqueVisitors7d: number; uniqueSessions7d: number; medianFirstTextMs: number | null;
  medianCompletionMs: number | null; mapSuccessRate: number | null;
  recentSessions: AdminSession[]; recentRuns: AdminHermesRun[]; errors: string[];
};

const ENV_KEYS = [
  ["supabaseUrl", "NEXT_PUBLIC_SUPABASE_URL"],
  ["serviceRoleKey", "SUPABASE_SERVICE_ROLE_KEY"],
  ["password", "ADMIN_PASSWORD"],
  ["sessionSecret", "ADMIN_SESSION_SECRET"],
] as const;

export function adminConfig() {
  return {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    password: process.env.ADMIN_PASSWORD ?? "",
    sessionSecret: process.env.ADMIN_SESSION_SECRET ?? "",
  };
}

export function adminConfigStatus() {
  const cfg = adminConfig();
  const missing = ENV_KEYS.filter(([k]) => !cfg[k]).map(([, env]) => env);
  return { ready: missing.length === 0, missing };
}

export function adminClient(): SupabaseClient {
  const { supabaseUrl, serviceRoleKey } = adminConfig();
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const cookieValue = (password = adminConfig().password) =>
  createHmac("sha256", adminConfig().sessionSecret).update(`jianlian-admin:${password}`).digest("hex");

export function verifyAdminPassword(password: string) {
  const { password: expected, sessionSecret } = adminConfig();
  return Boolean(expected && sessionSecret) && safeEqual(password, expected);
}

export function createAdminSessionCookie() {
  return {
    name: ADMIN_COOKIE,
    value: cookieValue(),
    options: {
      httpOnly: true, sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production", path: "/", maxAge: ADMIN_MAX_AGE,
    },
  };
}

export async function isAdminAuthenticated() {
  if (!adminConfigStatus().ready) return false;
  const value = (await cookies()).get(ADMIN_COOKIE)?.value ?? "";
  return safeEqual(value, cookieValue());
}

async function countRows(client: SupabaseClient, table: string, label: string): Promise<TableCount> {
  const { count, error } = await client.from(table).select("*", { count: "exact", head: true });
  return error ? { label, value: null, error: error.message } : { label, value: count ?? 0 };
}

const dateKey = (iso: string | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : "");
const asStr = (v: unknown) => (typeof v === "string" ? v : null);

function lastNDays(n: number) {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (n - 1));
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), count: 0 };
  });
}

function median(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function fetchHermesJson(path: string): Promise<Record<string, unknown>> {
  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  const token = process.env.HERMES_TOKEN || "";
  if (!base || !token) return {};
  const res = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  return res.ok ? await res.json().catch(() => ({})) : {};
}

export async function loadAdminDashboard(): Promise<AdminDashboard> {
  const client = adminClient();
  const errors: string[] = [];
  const generatedAt = new Date().toISOString();
  const since24h = new Date(Date.now() - 86_400_000).toISOString();
  const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const [counts, convRes, msgRes, activityRes, chartRes, auth] = await Promise.all([
    Promise.all([
      countRows(client, "conversations", "会话"),
      countRows(client, "messages", "消息"),
      countRows(client, "user_charts", "命盘"),
      countRows(client, "prediction_records", "预测复盘"),
    ]),
    client.from("conversations").select("id,user_id,title,updated_at").order("updated_at", { ascending: false }).limit(50),
    client.from("messages").select("id,user_id,conversation_id,role,content,model,persona,created_at").order("created_at", { ascending: false }).limit(120),
    client.from("messages").select("user_id,created_at,role,content").gte("created_at", since7d).order("created_at", { ascending: false }).limit(5000),
    client.from("user_charts").select("user_id,system,updated_at").order("updated_at", { ascending: false }).limit(30),
    client.auth.admin.listUsers({ page: 1, perPage: 100 }),
  ]);

  for (const c of counts) if (c.error) errors.push(`${c.label}: ${c.error}`);
  if (convRes.error) errors.push(`最近会话: ${convRes.error.message}`);
  if (msgRes.error) errors.push(`最近消息: ${msgRes.error.message}`);
  if (activityRes.error) errors.push(`活跃统计: ${activityRes.error.message}`);
  if (chartRes.error) errors.push(`命盘: ${chartRes.error.message}`);
  if (auth.error) errors.push(`认证用户: ${auth.error.message}`);

  let productEvents: AdminProductEvent[] = [];
  if (process.env.PRODUCT_EVENTS_STORAGE === "supabase") {
    const { data, error } = await client
      .from("product_events")
      .select("event_name,anonymous_id,session_id,user_id,path,metadata,occurred_at")
      .gte("occurred_at", since7d).order("occurred_at", { ascending: false }).limit(10000);
    if (error) errors.push(`产品事件: ${error.message}`);
    else productEvents = (data ?? []) as AdminProductEvent[];
  } else {
    try {
      const raw = (await fetchHermesJson("/events/recent?limit=10000")).events;
      if (Array.isArray(raw)) {
        productEvents = raw.map((e: Record<string, unknown>) => ({
          event_name: asStr(e.event_name), anonymous_id: asStr(e.anonymous_id), session_id: asStr(e.session_id),
          user_id: asStr(e.user_id), path: asStr(e.path), occurred_at: asStr(e.occurred_at),
          metadata: e.metadata && typeof e.metadata === "object" ? (e.metadata as Record<string, unknown>) : null,
        }));
      }
    } catch (e) { errors.push(`产品事件: ${e instanceof Error ? e.message : String(e)}`); }
  }
  productEvents = productEvents.filter((e) => Boolean(e.occurred_at && e.occurred_at >= since7d));

  let recentRuns: AdminHermesRun[] = [];
  try {
    const raw = (await fetchHermesJson("/runs/recent?limit=100")).runs;
    if (Array.isArray(raw)) recentRuns = raw as AdminHermesRun[];
  } catch (e) { errors.push(`Hermes 运行日志: ${e instanceof Error ? e.message : String(e)}`); }

  const active24 = new Set<string>(), active7 = new Set<string>();
  const daily = lastNDays(7);
  const dailyIndex = new Map(daily.map((d) => [d.date, d]));
  const kindCounts: Record<string, number> = {}, eventCounts: Record<string, number> = {};
  const visitors = new Set<string>(), sessions = new Set<string>();
  const firstTextValues: number[] = [], completionValues: number[] = [];
  const feedback = { helpful: 0, needsWork: 0 };
  const sessionMap = new Map<string, AdminSession>();

  for (const msg of activityRes.data ?? []) {
    const uid = typeof msg.user_id === "string" ? msg.user_id : "";
    if (uid) active7.add(uid);
    if (uid && msg.created_at && msg.created_at >= since24h) active24.add(uid);
    const day = dailyIndex.get(dateKey(msg.created_at));
    if (day) day.count += 1;
    if (msg.role === "user" && typeof msg.content === "string") {
      const kind = questionKind(msg.content);
      kindCounts[kind] = (kindCounts[kind] ?? 0) + 1;
    }
  }

  for (const ev of productEvents) {
    const name = ev.event_name ?? "";
    if (name) eventCounts[name] = (eventCounts[name] ?? 0) + 1;
    if (ev.anonymous_id) visitors.add(ev.anonymous_id);
    if (ev.session_id) sessions.add(ev.session_id);
    const meta = ev.metadata ?? {};
    if (name === "answer_feedback") {
      if (meta.value === "helpful") feedback.helpful += 1;
      if (meta.value === "needs_work") feedback.needsWork += 1;
    }
    if (ev.session_id && ev.occurred_at) {
      const s = sessionMap.get(ev.session_id) ?? {
        session_id: ev.session_id, anonymous_id: ev.anonymous_id, user_id: ev.user_id,
        first_seen: ev.occurred_at, last_seen: ev.occurred_at, event_count: 0,
        question_count: 0, completed_count: 0, last_event: name, last_path: "/", modes: [],
      };
      s.event_count += 1;
      if (name === "question_submit") s.question_count += 1;
      if (name === "question_complete") s.completed_count += 1;
      if (ev.anonymous_id) s.anonymous_id = ev.anonymous_id;
      if (ev.user_id) s.user_id = ev.user_id;
      if (ev.occurred_at < s.first_seen) s.first_seen = ev.occurred_at;
      if (ev.occurred_at >= s.last_seen) {
        s.last_seen = ev.occurred_at;
        s.last_event = name || s.last_event;
        s.last_path = ev.path || s.last_path;
      }
      if (typeof meta.mode === "string" && meta.mode && !s.modes.includes(meta.mode)) s.modes.push(meta.mode);
      sessionMap.set(ev.session_id, s);
    }
    const duration = Number(meta.duration_ms);
    if (name === "question_first_text" && Number.isFinite(duration)) firstTextValues.push(duration);
    if (name === "question_complete" && Number.isFinite(duration)) completionValues.push(duration);
  }

  const mapOk = eventCounts.map_success ?? 0, mapFail = eventCounts.map_failure ?? 0;
  return {
    generatedAt, counts, activeUsers7d: active7.size, activeUsers24h: active24.size,
    authUsers: auth.error ? [] : auth.data.users.map(({ id, email, created_at, last_sign_in_at }) => ({ id, email, created_at, last_sign_in_at })),
    recentConversations: (convRes.data ?? []) as AdminConversation[],
    recentMessages: ((msgRes.data ?? []) as AdminMessage[]).map((m) => ({
      ...m,
      content: typeof m.content === "string" ? m.content.slice(0, 120) : m.content,
      kind: m.role === "user" && m.content ? questionKind(m.content) : "",
    })),
    recentCharts: (chartRes.data ?? []) as AdminChart[],
    messageKindCounts: kindCounts, dailyMessages: daily, eventCounts, feedback,
    uniqueVisitors7d: visitors.size, uniqueSessions7d: sessions.size,
    medianFirstTextMs: median(firstTextValues), medianCompletionMs: median(completionValues),
    mapSuccessRate: mapOk + mapFail > 0 ? Math.round((mapOk / (mapOk + mapFail)) * 100) : null,
    recentSessions: [...sessionMap.values()].sort((a, b) => b.last_seen.localeCompare(a.last_seen)).slice(0, 100),
    recentRuns, errors,
  };
}
