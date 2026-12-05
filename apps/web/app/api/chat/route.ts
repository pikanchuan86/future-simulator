import { runHermes, type ChatMessage, type SendFn } from "@/lib/hermes";
import { getModelOption } from "@/lib/models";
import { shouldDisablePersonaForRisk } from "@/lib/question";
import { routeIntent } from "@/lib/intent-router.server";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { truncateMessages } from "@/lib/truncate-messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// The legacy runHermes name wraps Chassis /runs; DeepSeek Harness owns execution.
// This BFF validates input, routes intent with a rules fallback, and relays events.

const MAX_MSG_LEN = 8000;
const MAX_MESSAGES = 200;
const PUBLIC_ENGINE_ERROR = "服务现在有点忙,请稍后重试。";
const INTERRUPTED_ERROR = "回答被中断,请重试。";

function cleanTrackingId(value: unknown) {
  const text = typeof value === "string" ? value.trim() : "";
  return /^[A-Za-z0-9_-]{8,80}$/.test(text) ? text : undefined;
}

export async function POST(req: Request) {
  const requestId = crypto.randomUUID();
  const ip = clientIp(req);
  // 本机自托管为主；保留一个很宽的防误触护栏，不让正常连续对话撞限流。
  const limit = rateLimit(`chat:${ip}`, 300, 60_000);
  if (!limit.ok) {
    return new Response("请求过于频繁,请稍后再试。", {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfterSec) },
    });
  }

  if (!process.env.HERMES_URL) {
    return new Response("HERMES_URL 未配置", { status: 500 });
  }

  let inputMessages: ChatMessage[];
  let modelId: string | undefined;
  let lang: string | undefined;
  let persona = "";
  let sessionId: string | undefined;
  let conversationId: string | undefined;
  try {
    const body = await req.json();
    inputMessages = body?.messages;
    modelId = body?.model;
    lang = body?.lang;
    persona = body?.persona || "";
    sessionId = cleanTrackingId(body?.sessionId);
    conversationId = cleanTrackingId(body?.conversationId);
  } catch {
    return new Response("请求体不是合法 JSON", { status: 400 });
  }
  if (!Array.isArray(inputMessages) || inputMessages.length === 0) {
    return new Response("messages 不能为空", { status: 400 });
  }
  if (inputMessages.length > MAX_MESSAGES) {
    return new Response(`messages 最多 ${MAX_MESSAGES} 条`, { status: 400 });
  }
  for (const m of inputMessages) {
    if (
      !m ||
      (m.role !== "user" && m.role !== "assistant") ||
      typeof m.content !== "string"
    ) {
      return new Response("messages 格式无效", { status: 400 });
    }
    if (m.content.length > MAX_MSG_LEN) {
      return new Response(`单条消息最多 ${MAX_MSG_LEN} 字符`, { status: 400 });
    }
  }

  inputMessages = truncateMessages(inputMessages);
  const lastUser =
    [...inputMessages].reverse().find((m) => m.role === "user")?.content ?? "";
  const safePersona = shouldDisablePersonaForRisk(lastUser) ? "" : persona;
  const selected = getModelOption(modelId);

  const upstream = new AbortController();
  const abort = () => upstream.abort();
  req.signal.addEventListener("abort", abort, { once: true });
  if (req.signal.aborted) abort();

  const encoder = new TextEncoder();
  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send: SendFn = (obj) => {
        if (!upstream.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };
      let emittedAny = false;
      const markEmit = () => {
        emittedAny = true;
      };

      send({
        type: "status",
        text: "正在理解问题…",
      });

      const onFail = (interrupted: boolean) => {
        if (interrupted && emittedAny) {
          send({ type: "error", text: INTERRUPTED_ERROR });
        } else if (!emittedAny) {
          send({ type: "error", text: PUBLIC_ENGINE_ERROR });
        }
      };

      try {
        const routing = await routeIntent(inputMessages, { signal: upstream.signal });
        upstream.signal.throwIfAborted();
        console.info("[intent-route]", JSON.stringify({ recordedAt: new Date().toISOString(), requestId, ...routing }));
        send({ type: "intent", text: routing.kind });
        send({ type: "status", text: routing.kind === "future" ? "正在检索公开资料…" : "正在回答…" });
        await runHermes(
          {
            messages: inputMessages,
            lang,
            persona: safePersona,
            model: selected.hermes,
            intent: routing.kind,
            metadata: {
              app: "jianlian",
              protocolVersion: "2026-06-28",
              source: "next-bff",
              requestId,
              intentRouting: routing,
              ...(sessionId ? { sessionId } : {}),
              ...(conversationId ? { conversationId } : {}),
            },
          },
          send,
          {
            markEmit,
            emitted: () => emittedAny,
            signal: upstream.signal,
          },
        );
        if (!emittedAny) {
          send({ type: "error", text: "推演引擎暂时没有返回,请稍后重试。" });
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          onFail(true);
        } else {
          onFail(emittedAny);
        }
      }
      req.signal.removeEventListener("abort", abort);
      if (!upstream.signal.aborted) controller.close();
    },
    cancel() { abort(); },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
