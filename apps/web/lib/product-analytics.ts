export type ProductEventName =
  | "page_view"
  | "mode_change"
  | "question_submit"
  | "question_first_text"
  | "question_complete"
  | "question_stop"
  | "question_error"
  | "map_started"
  | "map_success"
  | "map_failure"
  | "map_zoom"
  | "followup_click"
  | "login_open"
  | "prediction_verdict"
  | "answer_feedback"
  | "calendar_reminder"
  | "home_entry"
  | "due_review_shown";

type EventProperties = Record<string, string | number | boolean | null | undefined>;

let currentUserId = "";

function storedId(storage: Storage, key: string) {
  const current = storage.getItem(key);
  if (current) return current;
  const next = crypto.randomUUID();
  storage.setItem(key, next);
  return next;
}

export function anonymousId() {
  if (typeof window === "undefined") return "";
  try {
    return storedId(window.localStorage, "jl_anon_id");
  } catch {
    return "";
  }
}

function sessionId() {
  if (typeof window === "undefined") return "";
  try {
    return storedId(window.sessionStorage, "jl_session_id");
  } catch {
    return "";
  }
}

export function analyticsSessionId() {
  return sessionId();
}

export function setAnalyticsUserId(userId?: string | null) {
  if (typeof window === "undefined") return;
  const value = typeof userId === "string" ? userId.trim() : "";
  currentUserId =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
      ? value
      : "";
}

export function trackProductEvent(
  event: ProductEventName,
  properties: EventProperties = {},
) {
  if (typeof window === "undefined") return;
  const metadata = Object.fromEntries(
    Object.entries(properties)
      .filter(([, value]) => value !== undefined)
      .slice(0, 16),
  );
  const payload = JSON.stringify({
    event,
    anonymousId: anonymousId(),
    sessionId: sessionId(),
    userId: currentUserId || undefined,
    path: window.location.pathname,
    metadata,
  });
  try {
    if (navigator.sendBeacon) {
      const sent = navigator.sendBeacon(
        "/api/events",
        new Blob([payload], { type: "application/json" }),
      );
      if (sent) return;
    }
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    });
  } catch {
    // Analytics must never block the product flow.
  }
}
