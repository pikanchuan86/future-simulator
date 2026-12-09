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
  let ziweiMode = false;
  let ziweiContext = "";
  try {
    const body = await req.json();
    inputMessages = body?.messages;
    modelId = body?.model;
    lang = body?.lang;
    persona = body?.persona || "";
    sessionId = cleanTrackingId(body?.sessionId);
    conversationId = cleanTrackingId(body?.conversationId);
    ziweiMode = body?.ziweiMode === true;
    ziweiContext = typeof body?.ziweiContext === "string" ? body.ziweiContext.trim().slice(0, 6000) : "";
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
        const routing = ziweiMode
          ? {
              kind: "normal" as const,
              source: "rules" as const,
              reason: "ziwei_mode",
              durationMs: 0,
              confidence: 1,
              model: "ziwei-local",
              rulesKind: "normal" as const,
              jevKind: null,
              disagreement: false,
              policyVersion: "2026-12-09-ziwei-v1",
            }
          : await routeIntent(inputMessages, { signal: upstream.signal });
        upstream.signal.throwIfAborted();
        console.info("[intent-route]", JSON.stringify({ recordedAt: new Date().toISOString(), requestId, ...routing }));
        send({ type: "intent", text: routing.kind });
        send({
          type: "status",
          text: ziweiMode
            ? "正在结合精确星盘与四化推演…"
            : routing.kind === "future"
              ? "正在检索公开资料…"
              : "正在回答…",
        });
        await runHermes(
          {
            messages: inputMessages,
            lang,
            persona: ziweiMode ? "" : safePersona,
            model: selected.hermes,
            intent: routing.kind,
            ...(ziweiMode
              ? {
                  system:
                    ziweiContext ||
                    "【紫微天机专业解盘模式】用户已提供离线确定性引擎算出的完整紫微斗数命盘、三方四正、宫干飞星四化与运限叠盘数据。请严格依据给定盘面星曜、庙旺、四化与引动进行深度断事：绝不重排或编造任何未列出的星曜；按用户要求的白话或专业风格清晰分段输出（核心格局/象义、现实机会与风险、时间窗口与行动建议、2-3条可复盘的观察信号），务实理性、不恐吓、不装神弄鬼。",
                }
              : {}),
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
