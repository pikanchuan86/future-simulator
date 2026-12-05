import { NextResponse } from "next/server";
import { adminClient, adminConfigStatus } from "@/lib/admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EVENT_NAMES = new Set([
  "page_view",
  "mode_change",
  "question_submit",
  "question_first_text",
  "question_complete",
  "question_stop",
  "question_error",
  "map_started",
  "map_success",
  "map_failure",
  "map_zoom",
  "followup_click",
  "login_open",
]);

function cleanId(value: unknown) {
  const text = typeof value === "string" ? value : "";
  return /^[A-Za-z0-9_-]{8,80}$/.test(text) ? text : null;
}

function cleanUserId(value: unknown) {
  const text = typeof value === "string" ? value : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    text,
  )
    ? text
    : null;
}

function cleanMetadata(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(key)) return false;
      return ["string", "number", "boolean"].includes(typeof item) || item === null;
    })
    .slice(0, 16)
    .map(([key, item]) => [key, typeof item === "string" ? item.slice(0, 160) : item]);
  return Object.fromEntries(entries);
}

export async function POST(request: Request) {
  const limit = rateLimit(`events:${clientIp(request)}`, 120, 60_000);
  if (!limit.ok) return new NextResponse(null, { status: 429 });
  const length = Number(request.headers.get("content-length") || "0");
  if (length > 12_000) return new NextResponse(null, { status: 413 });
  const body = await request.json().catch(() => null);
  const event = body && typeof body.event === "string" ? body.event : "";
  if (!EVENT_NAMES.has(event)) return new NextResponse(null, { status: 400 });
  const eventRow = {
    event_name: event,
    anonymous_id: cleanId(body.anonymousId),
    session_id: cleanId(body.sessionId),
    user_id: cleanUserId(body.userId),
    path: typeof body.path === "string" ? body.path.slice(0, 120) : "/",
    metadata: cleanMetadata(body.metadata),
  };
  if (
    process.env.PRODUCT_EVENTS_STORAGE === "supabase" &&
    adminConfigStatus().ready
  ) {
    const { error } = await adminClient().from("product_events").insert(eventRow);
    if (!error) return new NextResponse(null, { status: 202 });
  }

  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  const token = process.env.HERMES_TOKEN || "";
  if (!base || !token) return new NextResponse(null, { status: 204 });
  const fallback = await fetch(`${base}/events`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(eventRow),
    signal: AbortSignal.timeout(2000),
  }).catch(() => null);
  return new NextResponse(null, { status: fallback?.ok ? 202 : 204 });
}
