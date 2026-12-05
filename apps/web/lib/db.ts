import { supabase } from "./supabase";
import type { ZiweiChart, ZiweiInput } from "./ziwei";
import type { PathItem } from "./parse-answer";
import type { Verdict } from "./i18n";
import type { LocalChat } from "./local-chats";
import { packAnswer, unpackAnswer } from "./answer-intent";

export type ChartRow = { input: ZiweiInput; chart: ZiweiChart };

export type RecordRow = {
  id: string;
  question: string;
  model: string;
  headline: string;
  credibility: string | null;
  horizon: string | null;
  paths: PathItem[] | null;
  body: string | null;
  credibility_reason: string | null;
  sources: Record<string, unknown>[] | null;
  data_as_of: string | null;
  created_at: string;
  review_at: string;
  verdict: Verdict;
};

export async function loadChart(): Promise<ChartRow | null> {
  const { data, error } = await supabase
    .from("user_charts")
    .select("input,chart")
    .maybeSingle();
  if (error || !data) return null;
  return { input: data.input as ZiweiInput, chart: data.chart as ZiweiChart };
}

export async function saveChart(
  userId: string,
  input: ZiweiInput,
  chart: ZiweiChart,
): Promise<boolean> {
  const { error } = await supabase.from("user_charts").upsert({
    user_id: userId,
    system: "ziwei",
    input,
    chart,
    updated_at: new Date().toISOString(),
  });
  return !error;
}

export async function deleteChart(userId: string): Promise<boolean> {
  const { error } = await supabase.from("user_charts").delete().eq("user_id", userId);
  return !error;
}

export type ConvRow = { id: string; title: string | null; updated_at: string };
export type MsgRow = {
  id?: string;
  created_at?: string;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
  persona?: string | null;
  intent?: "future" | "normal";
};

export async function listConversations(): Promise<ConvRow[]> {
  const { data, error } = await supabase
    .from("conversations")
    .select("id,title,updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) return [];
  return data ?? [];
}

export async function createConversation(
  userId: string,
  title: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("conversations")
    .insert({ user_id: userId, title: title.slice(0, 80) })
    .select("id")
    .single();
  if (error) return null;
  return data.id;
}

export async function loadMessages(convId: string): Promise<MsgRow[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("id,role,content,model,persona,created_at")
    .eq("conversation_id", convId)
    .order("created_at", { ascending: true });
  if (error) return [];
  return (data ?? []).map((m: MsgRow) => m.role === "assistant" ? { ...m, ...unpackAnswer(m.content) } : m);
}

export async function saveMessage(
  userId: string,
  convId: string,
  m: MsgRow,
): Promise<boolean> {
  const row = {
    ...(m.id ? { id: m.id } : {}),
    ...(m.created_at ? { created_at: m.created_at } : {}),
    user_id: userId,
    conversation_id: convId,
    role: m.role,
    content: m.role === "assistant" && m.intent ? packAnswer(m.content, m.intent) : m.content,
    model: m.model ?? null,
    persona: m.persona ?? null,
  };
  const { error } = m.id
    ? await supabase.from("messages").upsert(row, { onConflict: "id", ignoreDuplicates: true })
    : await supabase.from("messages").insert(row);
  if (error) throw new Error("Message could not be saved");
  // A metadata failure must not turn a saved message into a failed answer.
  try {
    const { error: metadataError } = await supabase.from("conversations")
      .update({ updated_at: new Date().toISOString() }).eq("id", convId);
    return !metadataError;
  } catch { return false; }
}

export async function ensureConversation(userId: string, id: string, title: string): Promise<void> {
  const { error } = await supabase.from("conversations").upsert(
    { id, user_id: userId, title: title.slice(0, 80) },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw new Error("Conversation could not be saved");
}

/** 删除会话(messages 表需配置 ON DELETE CASCADE,见 supabase/migrations) */
export async function deleteConversation(convId: string): Promise<boolean> {
  const { error } = await supabase.from("conversations").delete().eq("id", convId);
  return !error;
}

export async function listRecords(): Promise<RecordRow[]> {
  const records: RecordRow[] = [];
  for (let start = 0; ; start += 200) {
    const { data, error } = await supabase.from("prediction_records").select("*")
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(start, start + 199);
    if (error) throw new Error("Prediction records could not be loaded");
    const page = (data ?? []) as RecordRow[];
    records.push(...page);
    if (page.length < 200) return records;
  }
}

export async function saveRecord(
  userId: string,
  rec: {
    id: string;
    question: string;
    model: string;
    headline: string;
    credibility?: string;
    horizon?: string;
    paths?: PathItem[];
    body?: string;
    credibilityReason?: string;
    sources?: Record<string, unknown>[];
    dataAsOf?: string;
    createdAt: number;
    reviewAt: number;
    verdict: Verdict;
  },
): Promise<boolean> {
  const { error } = await supabase.from("prediction_records").upsert({
    id: rec.id,
    user_id: userId,
    question: rec.question,
    model: rec.model,
    headline: rec.headline,
    credibility: rec.credibility ?? null,
    horizon: rec.horizon ?? null,
    paths: rec.paths ?? null,
    body: rec.body ?? null,
    credibility_reason: rec.credibilityReason ?? null,
    sources: rec.sources ?? null,
    data_as_of: rec.dataAsOf ?? null,
    created_at: new Date(rec.createdAt).toISOString(),
    review_at: new Date(rec.reviewAt).toISOString(),
    verdict: rec.verdict,
  });
  return !error;
}

export async function updateRecordVerdict(
  id: string,
  verdict: Verdict,
): Promise<boolean> {
  const { error } = await supabase
    .from("prediction_records")
    .update({ verdict })
    .eq("id", id);
  return !error;
}

export async function updateReviewDate(id: string, reviewAt: number): Promise<boolean> {
  const { error } = await supabase.from("prediction_records")
    .update({ review_at: new Date(reviewAt).toISOString() }).eq("id", id);
  return !error;
}

export async function deleteRecord(id: string): Promise<boolean> {
  const { error } = await supabase.from("prediction_records").delete().eq("id", id);
  return !error;
}

async function syncId(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))).slice(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Explicit, idempotent import; preserve the local copy even if cloud sync fails. */
export async function syncLocalChat(userId: string, chat: LocalChat): Promise<boolean> {
  const id = await syncId(`${userId}:${chat.id}`);
  const { error } = await supabase.from("conversations").upsert(
    { id, user_id: userId, title: chat.title, updated_at: chat.updated_at },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) return false;
  const rows = [];
  for (const [index, message] of chat.messages.entries()) {
    if (!message.content || message.error) continue;
    rows.push({ id: await syncId(`${userId}:${chat.id}:${index}`), user_id: userId,
      conversation_id: id, role: message.role,
      content: message.role === "assistant" && message.intent ? packAnswer(message.content, message.intent) : message.content,
      created_at: message.created_at || new Date(Date.parse(chat.created_at || chat.updated_at) + index).toISOString() });
  }
  if (!rows.length) return true;
  const { error: messageError } = await supabase.from("messages").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  return !messageError;
}
