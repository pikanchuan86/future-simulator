import type { QuestionKind } from "./question";
import { resolveQuestion } from "./conversation-context";
import type { IntentRoute } from "./intent-router.server";
import { normalizeResultHeader, type ResultHeader } from "./parse-answer";
import { groundReportAnswer } from "./report-answer";

export type ChatMessage = { role: "user" | "assistant"; content: string };
export type StreamEvent = {
  type: string;
  text: string;
  data?: unknown;
  meta?: Record<string, unknown>;
};
export type SendFn = (obj: StreamEvent) => void;
export type HermesIntent = QuestionKind;

export type HermesRunRequest = {
  messages: ChatMessage[];
  // 推演 IP 的单一真源在底盘加载的 SOUL.md;BFF 不再注入 system(留空即可)。
  system?: string;
  lang?: string;
  persona?: string;
  intent: HermesIntent;
  model?: { model: string; provider: string };
  metadata?: {
    app: "jianlian";
    protocolVersion: "2026-06-28";
    source: "next-bff";
    requestId: string;
    sessionId?: string;
    conversationId?: string;
    intentRouting?: IntentRoute;
  };
};

type RunHooks = {
  markEmit: () => void;
  emitted: () => boolean;
  signal?: AbortSignal;
};

const PUBLIC_ENGINE_ERROR = "服务现在有点忙,请稍后重试。";

function buildConversationPrompt(messages: ChatMessage[]): string {
  if (messages.length <= 1) return messages[messages.length - 1]?.content ?? "";
  return messages
    .map((m) => (m.role === "user" ? "【用户】" : "【你上一轮的推演】") + "\n" + m.content)
    .join("\n\n");
}

function taskPrefix(intent: HermesIntent) {
  // 详细输出契约在 SOUL.md;这里只留一行意图锚点,避免 BFF/SOUL 双份漂移。
  if (intent === "future") {
    return "【本次意图】未来推演。按 SOUL:先 ```future JSON,再短版建联报告。\n\n";
  }
  return "【本次意图】普通问答。按 SOUL 直接答,不解释内部分类。\n\n";
}

function buildLegacyPrompt(run: HermesRunRequest) {
  // system 为空时不注入(IP 单源在 SOUL.md);仅保留轻量的 taskPrefix 输出约定。
  const systemBlock = run.system
    ? `【系统规则·必须遵守】\n${run.system}\n\n`
    : "";
  return (
    systemBlock +
    taskPrefix(run.intent) +
    buildConversationPrompt(run.messages)
  );
}

function buildV2Envelope(run: HermesRunRequest) {
  return {
    metadata: run.metadata ?? {
      app: "jianlian",
      protocolVersion: "2026-06-28",
      source: "next-bff",
      requestId: crypto.randomUUID(),
    },
    intent: run.intent,
    lang: run.lang || "zh",
    persona: run.persona || "",
    model: run.model,
    system: run.system ?? "",
    messages: run.messages,
    context: { researchQuestion: resolveQuestion(run.messages).query },
    toolsets: [],
    instructions: {},
    outputContract: {
      stream: "ndjson",
      events: ["status", "text", "text_replace", "result", "done", "error"],
      client: "jianlian-web",
    },
  };
}

function normalizeStatus(text: string, intent: HermesIntent) {
  if (/已连接|建联处理中/.test(text)) return "";
  if (/查|搜|search|读取|资料|web/i.test(text)) {
    return intent === "future" ? "🔍 正在查现状…" : "🔍 正在查资料…";
  }
  return intent === "normal" ? "正在回答…" : "正在处理…";
}

async function streamHermesResponse(
  res: Response,
  intent: HermesIntent,
  send: SendFn,
  hooks: RunHooks,
  lang = "zh",
) {
  if (!res.ok || !res.body) throw new Error(PUBLIC_ENGINE_ERROR);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let report = "";
  let verified: ResultHeader | null = null;
  let groundedAtResult: string | null = null;
  const publishGroundedReport = () => {
    send({ type: "text_replace", text: groundReportAnswer(report, verified, lang) });
    groundedAtResult = report;
    hooks.markEmit();
  };

  const apply = (line: string) => {
    const s = line.trim();
    if (!s) return;
    let obj: {
      type?: string;
      text?: string;
      data?: unknown;
      meta?: Record<string, unknown>;
      url?: string;
      image?: string;
      path?: string;
    };
    try {
      obj = JSON.parse(s);
    } catch {
      return;
    }
    if (!obj?.type || obj.type === "thinking") return;
    if (obj.type === "error" && !hooks.emitted()) {
      throw new Error(PUBLIC_ENGINE_ERROR);
    }
    if (obj.type === "status") {
      const status = normalizeStatus(obj.text ?? "", intent);
      if (!status) return;
      obj.text = status;
    }
    if (obj.type === "media" || obj.type === "image") {
      const ref = obj.url || obj.image || obj.path || obj.text || "";
      // 本地 Hermes 图片服务已经退役;只接受引擎明确给出的公网或 data URL,
      // 避免把 /api/hermes-media/... 这类失效地址渲染给用户。
      if (!/^https?:\/\//i.test(ref) && !/^data:image\//i.test(ref)) return;
      const text = `\n\n![建联预测图谱](${ref})\n\n`;
      report += text;
      send({ type: "text", text });
      hooks.markEmit();
      return;
    }
    if (obj.type === "text") report += obj.text ?? "";
    if (obj.type === "text_replace") {
      report = obj.text ?? "";
      verified = null;
      groundedAtResult = null;
    }
    if (intent === "future" && obj.type === "result") {
      verified = normalizeResultHeader(obj.data);
      publishGroundedReport();
    }
    if (intent === "future" && obj.type === "done" && groundedAtResult !== report) {
      publishGroundedReport();
      if (verified) send({ type: "result", text: "", data: verified });
    }
    send({
      type: obj.type,
      text: obj.text ?? "",
      data: obj.data,
      meta: obj.meta,
    });
    if (["text", "text_replace", "result"].includes(obj.type)) hooks.markEmit();
  };

  for (;;) {
    if (hooks.signal?.aborted) {
      await reader.cancel();
      throw new DOMException("Aborted", "AbortError");
    }
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) apply(line);
  }
  if (buf.trim()) apply(buf);
}

export async function runHermes(run: HermesRunRequest, send: SendFn, hooks: RunHooks) {
  const base = process.env.HERMES_URL?.replace(/\/$/, "");
  if (!base) throw new Error("HERMES_URL is not configured");
  const token = process.env.HERMES_TOKEN || "";
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // /runs 是当前协议；保留 404 回退，便于 agent 与 web 分步滚动发布。
  const protocol = process.env.HERMES_PROTOCOL || "v2";
  const useV2 = protocol === "v2";
  const v2Body = JSON.stringify(buildV2Envelope(run));
  const legacyBody = JSON.stringify({
    prompt: buildLegacyPrompt(run),
    lang: run.lang || "zh",
    persona: run.persona || "",
    intent: run.intent,
    ...(run.model ? { model: run.model.model, provider: run.model.provider } : {}),
  });

  const res = await fetch(base + (useV2 ? "/runs" : "/chat"), {
    method: "POST",
    headers,
    body: useV2 ? v2Body : legacyBody,
    signal: hooks.signal,
  });
  if (useV2 && [404, 405, 501].includes(res.status)) {
    const fallback = await fetch(base + "/chat", {
      method: "POST",
      headers,
      body: legacyBody,
      signal: hooks.signal,
    });
    await streamHermesResponse(fallback, run.intent, send, hooks, run.lang);
    return;
  }
  await streamHermesResponse(res, run.intent, send, hooks, run.lang);
}
