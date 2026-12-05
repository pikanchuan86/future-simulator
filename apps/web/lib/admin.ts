import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { questionKind } from "./question";

export const ADMIN_COOKIE = "jl_admin";
const ADMIN_MAX_AGE = 60 * 60 * 12;

type TableCount = {
  label: string;
  value: number | null;
  error?: string;
};

export type AdminConversation = {
  id: string;
  user_id: string | null;
  title: string | null;
  updated_at: string | null;
};

export type AdminMessage = {
  id?: string;
  user_id: string | null;
  conversation_id: string | null;
  role: string | null;
  content: string | null;
  model: string | null;
  persona: string | null;
  created_at: string | null;
  kind?: string;
};

export type AdminChart = {
  user_id: string | null;
  system: string | null;
  updated_at: string | null;
};

export type AdminHermesRun = {
  request_id?: string;
  session_id?: string | null;
  conversation_id?: string | null;
  started_at?: string;
  intent?: string;
  model?: string;
  provider?: string;
  status?: string;
  duration_ms?: number | null;
  first_text_ms?: number | null;
  tool_calls?: number;
  structured?: boolean;
  error?: string;
};

type AdminProductEvent = {
  event_name: string | null;
  anonymous_id: string | null;
  session_id: string | null;
  user_id: string | null;
  path: string | null;
  metadata: Record<string, unknown> | null;
  occurred_at: string | null;
};

export type AdminSession = {
  session_id: string;
  anonymous_id: string | null;
  user_id: string | null;
  first_seen: string;
  last_seen: string;
  event_count: number;
  question_count: number;
  completed_count: number;
  last_event: string;
  last_path: string;
  modes: string[];
};

export type AdminDashboard = {
  generatedAt: string;
  counts: TableCount[];
  activeUsers7d: number;
  activeUsers24h: number;
  authUsers: Pick<User, "id" | "email" | "created_at" | "last_sign_in_at">[];
  recentConversations: AdminConversation[];
  recentMessages: AdminMessage[];
  recentCharts: AdminChart[];
  messageKindCounts: Record<string, number>;
  dailyMessages: { date: string; count: number }[];
  eventCounts: Record<string, number>;
  feedback: { helpful: number; needsWork: number };
  uniqueVisitors7d: number;
  uniqueSessions7d: number;
  medianFirstTextMs: number | null;
  medianCompletionMs: number | null;
  mapSuccessRate: number | null;
  recentSessions: AdminSession[];
  recentRuns: AdminHermesRun[];
  errors: string[];
};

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
  return {
    ready: Boolean(
      cfg.supabaseUrl && cfg.serviceRoleKey && cfg.password && cfg.sessionSecret,
    ),
    missing: [
      !cfg.supabaseUrl ? "NEXT_PUBLIC_SUPABASE_URL" : "",
      !cfg.serviceRoleKey ? "SUPABASE_SERVICE_ROLE_KEY" : "",
      !cfg.password ? "ADMIN_PASSWORD" : "",
      !cfg.sessionSecret ? "ADMIN_SESSION_SECRET" : "",
    ].filter(Boolean),
  };
}

export function adminClient(): SupabaseClient {
  const cfg = adminConfig();
  return createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function cookieValue(password = adminConfig().password) {
  const { sessionSecret } = adminConfig();
  return createHmac("sha256", sessionSecret)
    .update(`jianlian-admin:${password}`)
    .digest("hex");
}

export function verifyAdminPassword(password: string) {
  const cfg = adminConfig();
  if (!cfg.password || !cfg.sessionSecret) return false;
  return safeEqual(password, cfg.password);
}

export function createAdminSessionCookie() {
  return {
    name: ADMIN_COOKIE,
    value: cookieValue(),
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: ADMIN_MAX_AGE,
    },
  };
}

export async function isAdminAuthenticated() {
  const { ready } = adminConfigStatus();
  if (!ready) return false;
  const jar = await cookies();
  const value = jar.get(ADMIN_COOKIE)?.value ?? "";
  return safeEqual(value, cookieValue());
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function countRows(
  client: SupabaseClient,
  table: string,
  label: string,
): Promise<TableCount> {
  const { count, error } = await client
    .from(table)
    .select("*", { count: "exact", head: true });
  if (error) return { label, value: null, error: error.message };
  return { label, value: count ?? 0 };
}

function dateKey(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toISOString().slice(0, 10);
}

function lastNDays(n: number) {
  const days: { date: string; count: number }[] = [];
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    days.push({ date: d.toISOString().slice(0, 10), count: 0 });
  }
  return days;
}

function median(values: number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

async function loadHermesRuns(): Promise<AdminHermesRun[]> {
  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  const token = process.env.HERMES_TOKEN || "";
  if (!base || !token) return [];
  const response = await fetch(`${base}/runs/recent?limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) return [];
  const payload = await response.json().catch(() => ({}));
  return Array.isArray(payload?.runs) ? payload.runs : [];
}

async function loadHermesEvents(): Promise<AdminProductEvent[]> {
  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  const token = process.env.HERMES_TOKEN || "";
  if (!base || !token) return [];
  const response = await fetch(`${base}/events/recent?limit=10000`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) return [];
  const payload = await response.json().catch(() => ({}));
  if (!Array.isArray(payload?.events)) return [];
  return payload.events.map((event: Record<string, unknown>) => ({
    event_name: typeof event.event_name === "string" ? event.event_name : null,
    anonymous_id: typeof event.anonymous_id === "string" ? event.anonymous_id : null,
    session_id: typeof event.session_id === "string" ? event.session_id : null,
    user_id: typeof event.user_id === "string" ? event.user_id : null,
    path: typeof event.path === "string" ? event.path : null,
    metadata:
      event.metadata && typeof event.metadata === "object"
        ? (event.metadata as Record<string, unknown>)
        : null,
    occurred_at: typeof event.occurred_at === "string" ? event.occurred_at : null,
  }));
}

export async function loadAdminDashboard(): Promise<AdminDashboard> {
  const client = adminClient();
  const errors: string[] = [];
  const generatedAt = new Date().toISOString();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const counts = await Promise.all([
    countRows(client, "conversations", "会话"),
    countRows(client, "messages", "消息"),
    countRows(client, "user_charts", "命盘"),
    countRows(client, "prediction_records", "预测复盘"),
  ]);
  for (const c of counts) if (c.error) errors.push(`${c.label}: ${c.error}`);

  const { data: recentConversations, error: convError } = await client
    .from("conversations")
    .select("id,user_id,title,updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (convError) errors.push(`最近会话: ${convError.message}`);

  const { data: recentMessages, error: msgError } = await client
    .from("messages")
    .select("id,user_id,conversation_id,role,content,model,persona,created_at")
    .order("created_at", { ascending: false })
    .limit(120);
  if (msgError) errors.push(`最近消息: ${msgError.message}`);

  const { data: activityMessages, error: activityError } = await client
    .from("messages")
    .select("user_id,created_at,role,content")
    .gte("created_at", since7d)
    .order("created_at", { ascending: false })
    .limit(5000);
  if (activityError) errors.push(`活跃统计: ${activityError.message}`);

  const { data: charts, error: chartError } = await client
    .from("user_charts")
    .select("user_id,system,updated_at")
    .order("updated_at", { ascending: false })
    .limit(30);
  if (chartError) errors.push(`命盘: ${chartError.message}`);

  let productEvents: AdminProductEvent[] = [];
  if (process.env.PRODUCT_EVENTS_STORAGE === "supabase") {
    const { data: storedProductEvents, error: eventError } = await client
      .from("product_events")
      .select("event_name,anonymous_id,session_id,user_id,path,metadata,occurred_at")
      .gte("occurred_at", since7d)
      .order("occurred_at", { ascending: false })
      .limit(10000);
    if (!eventError) productEvents = (storedProductEvents ?? []) as AdminProductEvent[];
    else errors.push(`产品事件: ${eventError.message}`);
  } else {
    try {
      productEvents = await loadHermesEvents();
    } catch (error) {
      errors.push(`产品事件: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  productEvents = productEvents.filter(
    (event) => Boolean(event.occurred_at && event.occurred_at >= since7d),
  );

  let recentRuns: AdminHermesRun[] = [];
  try {
    recentRuns = await loadHermesRuns();
  } catch (error) {
    errors.push(`Hermes 运行日志: ${error instanceof Error ? error.message : String(error)}`);
  }

  const authUsers: AdminDashboard["authUsers"] = [];
  const auth = await client.auth.admin.listUsers({ page: 1, perPage: 100 });
  if (auth.error) {
    errors.push(`认证用户: ${auth.error.message}`);
  } else {
    authUsers.push(
      ...auth.data.users.map((u) => ({
        id: u.id,
        email: u.email,
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at,
      })),
    );
  }

  const active24 = new Set<string>();
  const active7 = new Set<string>();
  const daily = lastNDays(7);
  const dailyIndex = new Map(daily.map((d) => [d.date, d]));
  const kindCounts: Record<string, number> = {};
  const eventCounts: Record<string, number> = {};
  const visitors = new Set<string>();
  const sessions = new Set<string>();
  const firstTextValues: number[] = [];
  const completionValues: number[] = [];
  const feedback = { helpful: 0, needsWork: 0 };
  const sessionMap = new Map<string, AdminSession>();

  for (const msg of activityMessages ?? []) {
    const userId = typeof msg.user_id === "string" ? msg.user_id : "";
    if (userId) active7.add(userId);
    if (userId && msg.created_at && msg.created_at >= since24h) active24.add(userId);
    const day = dailyIndex.get(dateKey(msg.created_at));
    if (day) day.count += 1;
    if (msg.role === "user" && typeof msg.content === "string") {
      const kind = questionKind(msg.content);
      kindCounts[kind] = (kindCounts[kind] ?? 0) + 1;
    }
  }

  for (const event of productEvents ?? []) {
    const name = typeof event.event_name === "string" ? event.event_name : "";
    if (name) eventCounts[name] = (eventCounts[name] ?? 0) + 1;
    if (event.anonymous_id) visitors.add(String(event.anonymous_id));
    if (event.session_id) sessions.add(String(event.session_id));
    const metadata =
      event.metadata && typeof event.metadata === "object"
        ? (event.metadata as Record<string, unknown>)
        : {};
    if (name === "answer_feedback") {
      if (metadata.value === "helpful") feedback.helpful += 1;
      if (metadata.value === "needs_work") feedback.needsWork += 1;
    }
    if (event.session_id && event.occurred_at) {
      const sessionId = String(event.session_id);
      const seenAt = event.occurred_at;
      const current = sessionMap.get(sessionId);
      const session =
        current ?? {
          session_id: sessionId,
          anonymous_id: event.anonymous_id,
          user_id: event.user_id,
          first_seen: seenAt,
          last_seen: seenAt,
          event_count: 0,
          question_count: 0,
          completed_count: 0,
          last_event: name,
          last_path: "/",
          modes: [],
        };
      session.event_count += 1;
      if (name === "question_submit") session.question_count += 1;
      if (name === "question_complete") session.completed_count += 1;
      if (event.anonymous_id) session.anonymous_id = event.anonymous_id;
      if (event.user_id) session.user_id = event.user_id;
      if (seenAt < session.first_seen) session.first_seen = seenAt;
      if (seenAt >= session.last_seen) {
        session.last_seen = seenAt;
        session.last_event = name || session.last_event;
        session.last_path = event.path || session.last_path;
      }
      const mode = typeof metadata.mode === "string" ? metadata.mode : "";
      if (mode && !session.modes.includes(mode)) session.modes.push(mode);
      sessionMap.set(sessionId, session);
    }
    const duration = Number(metadata.duration_ms);
    if (name === "question_first_text" && Number.isFinite(duration)) {
      firstTextValues.push(duration);
    }
    if (name === "question_complete" && Number.isFinite(duration)) {
      completionValues.push(duration);
    }
  }

  const mapSuccess = eventCounts.map_success ?? 0;
  const mapFailure = eventCounts.map_failure ?? 0;

  const shapedMessages = ((recentMessages ?? []) as AdminMessage[]).map((m) => ({
    ...m,
    // 后台列表只留摘要,降低口令泄露时的隐私面
    content: typeof m.content === "string" ? m.content.slice(0, 120) : m.content,
    kind: m.role === "user" && m.content ? questionKind(m.content) : "",
  }));

  return {
    generatedAt,
    counts,
    activeUsers7d: active7.size,
    activeUsers24h: active24.size,
    authUsers,
    recentConversations: (recentConversations ?? []) as AdminConversation[],
    recentMessages: shapedMessages,
    recentCharts: (charts ?? []) as AdminChart[],
    messageKindCounts: kindCounts,
    dailyMessages: daily,
    eventCounts,
    feedback,
    uniqueVisitors7d: visitors.size,
    uniqueSessions7d: sessions.size,
    medianFirstTextMs: median(firstTextValues),
    medianCompletionMs: median(completionValues),
    mapSuccessRate:
      mapSuccess + mapFailure > 0
        ? Math.round((mapSuccess / (mapSuccess + mapFailure)) * 100)
        : null,
    recentSessions: [...sessionMap.values()]
      .sort((a, b) => b.last_seen.localeCompare(a.last_seen))
      .slice(0, 100),
    recentRuns,
    errors,
  };
}
