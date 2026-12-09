"""Jianlian event adapter for the DeepSeek Harness runtime."""

import asyncio
import datetime
import json
import re
import time
import uuid

import httpx

import futurecard
import promptkit
import settings
from providers import ProviderError
from research import collect_research, ground_header
from runlog import append_run_log
from settings import HARNESS_MODEL, HARNESS_SERVICE_TIER, HARNESS_URL, MAX_SECONDS, TOKEN

_REALTIME_SEARCH_RE = re.compile(
    r"今天|昨天|昨日|明天|刚刚|最新|新闻|股价|汇率|天气|实时|搜索|查一下|查证|现价|目前多少|"
    r"\b(?:today|yesterday|latest|breaking|news|price|weather|search|current)\b",
    re.IGNORECASE,
)


def _should_use_direct_fast_path(body: dict, intent: str, last_user: str) -> bool:
    """Bypass Harness subprocess cold-start for Ziwei readings and non-search normal chats."""
    if not settings.DIRECT_LLM_BASE or intent != "normal":
        return False
    custom_system = str(body.get("system") or "").strip()
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    if metadata.get("ziweiMode") is True or ("紫微" in custom_system or "紫薇" in custom_system):
        return True
    return not _REALTIME_SEARCH_RE.search(last_user)


def _build_direct_messages(body: dict, lang: str) -> list[dict]:
    custom_system = str(body.get("system") or "").strip()
    persona_text = promptkit.load_persona(str(body.get("persona") or ""))
    if custom_system and ("紫微" in custom_system or "紫薇" in custom_system):
        sys_prompt = promptkit._IDENTITY_RULE + "\n\n" + custom_system
    else:
        today = datetime.date.today().isoformat()
        parts = [
            f"(今天是 {today}。)",
            promptkit._IDENTITY_RULE,
            "你是「建联」，务实、简洁、说真话的 AI 顾问。先给结论或立场，再给理由；不确定就直说，绝不编造；不做选股。",
        ]
        if lang == "en":
            parts.append("Respond ENTIRELY in English.")
        if persona_text:
            parts.append("【参考思维框架（仅借鉴分析方法，严禁冒充本人）】\n" + persona_text)
        sys_prompt = "\n\n".join(parts)

    msgs: list[dict] = [{"role": "system", "content": sys_prompt}]
    raw_messages = body.get("messages") if isinstance(body.get("messages"), list) else []
    for m in raw_messages[-20:]:
        if not isinstance(m, dict):
            continue
        role = m.get("role")
        if role not in ("user", "assistant"):
            continue
        content = str(m.get("content") or "")[:8000]
        if content:
            msgs.append({"role": role, "content": content})
    return msgs


async def _run_direct_llm(
    client: httpx.AsyncClient,
    body: dict,
    lang: str,
    send,
    metrics: dict,
    output_parts: list[str],
    run_log: dict,
    t0: float,
) -> None:
    llm_t0 = time.monotonic()
    payload = {
        "model": settings.DIRECT_LLM_MODEL or HARNESS_MODEL,
        "messages": _build_direct_messages(body, lang),
        "stream": True,
        "max_tokens": 4096,
        "chat_template_kwargs": {"enable_thinking": False},
        "reasoning": {"effort": "none"},
        "stream_options": {"include_usage": True},
    }
    headers = {"Content-Type": "application/json"}
    if settings.DIRECT_LLM_KEY:
        headers["Authorization"] = f"Bearer {settings.DIRECT_LLM_KEY}"

    async with client.stream(
        "POST",
        settings.DIRECT_LLM_BASE + "/chat/completions",
        headers=headers,
        json=payload,
        timeout=httpx.Timeout(connect=5.0, read=MAX_SECONDS, write=30.0, pool=10.0),
    ) as resp:
        if resp.status_code != 200:
            detail = (await resp.aread()).decode("utf-8", "ignore")[:400]
            raise ProviderError(f"Direct LLM HTTP {resp.status_code}: {detail}")
        async for raw in resp.aiter_lines():
            line = raw.strip()
            if not line or not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            if data_str == "[DONE]":
                break
            try:
                chunk = json.loads(data_str)
            except json.JSONDecodeError:
                continue
            usage = chunk.get("usage")
            if isinstance(usage, dict):
                details = usage.get("prompt_tokens_details")
                if isinstance(details, dict) and isinstance(details.get("cached_tokens"), int):
                    run_log["cached_tokens"] = details["cached_tokens"]
            choices = chunk.get("choices")
            if not isinstance(choices, list) or not choices:
                continue
            delta = choices[0].get("delta") if isinstance(choices[0], dict) else None
            text = str((delta or {}).get("content") or "")
            if text:
                if metrics["first_text_ms"] is None:
                    metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
                output_parts.append(text)
                await send({"type": "text", "text": text})

    run_log["worker"] = "direct-omlx"
    run_log["model"] = settings.DIRECT_LLM_MODEL or HARNESS_MODEL
    run_log["llm_calls"] = 1
    run_log["llm_ms"] = int((time.monotonic() - llm_t0) * 1000)
    run_log["fallback_used"] = False


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _apply_harness_meta(run_log: dict, meta: object) -> None:
    if not isinstance(meta, dict):
        return
    if isinstance(meta.get("upstreamModel"), str) and meta["upstreamModel"].strip():
        run_log["model"] = meta["upstreamModel"].strip()[:120]
    if isinstance(meta.get("upstreamProvider"), str) and meta["upstreamProvider"].strip():
        run_log["upstream_provider"] = meta["upstreamProvider"].strip()[:60]
    if isinstance(meta.get("fallbackUsed"), bool):
        run_log["fallback_used"] = bool(run_log.get("fallback_used")) or meta["fallbackUsed"]
    for src, dst in (("llmCalls", "llm_calls"), ("llmMs", "llm_ms")):
        val = meta.get(src)
        if isinstance(val, int) and not isinstance(val, bool):
            run_log[dst] = int(run_log.get(dst, 0)) + val


class Heartbeat:
    def __init__(self, emit):
        self._emit, self._last, self._task = emit, time.monotonic(), None

    def touch(self):
        self._last = time.monotonic()

    async def _run(self):
        while True:
            await asyncio.sleep(2)
            if time.monotonic() - self._last >= 12:
                self._last = time.monotonic()
                await self._emit({"type": "status", "text": "正在整理关键变量与证据…"})

    def start(self):
        self._task = asyncio.create_task(self._run())

    def stop(self):
        if self._task:
            self._task.cancel()


async def run_harness_loop(client: httpx.AsyncClient, body: dict, emit) -> None:
    """Drive one DeepSeek Harness session while preserving Jianlian's NDJSON contract."""
    started_at, t0 = utc_now(), time.monotonic()
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    request_id = str(metadata.get("requestId") or uuid.uuid4())
    session_id = str(metadata.get("sessionId") or "")[:80] or None
    conversation_id = str(metadata.get("conversationId") or "")[:80] or None
    intent = str(body.get("intent") or "normal")
    lang = str(body.get("lang") or "zh")
    model_spec = body.get("model") if isinstance(body.get("model"), dict) else {}
    provider_key = str(model_spec.get("provider") or "") or "default"
    metrics = {"first_text_ms": None, "tool_calls": 0, "last_status": ""}
    output_parts: list[str] = []
    heartbeat = Heartbeat(emit)
    run_log = {
        "request_id": request_id, "started_at": started_at, "intent": intent,
        "model": HARNESS_MODEL, "service_tier": HARNESS_SERVICE_TIER or None,
        "provider": provider_key, "worker": "deepseek-harness",
        "session_id": session_id, "conversation_id": conversation_id,
    }
    routing = metadata.get("intentRouting")
    if isinstance(routing, dict):
        run_log["intent_routing"] = {
            k: routing[k] for k in ("kind", "source", "reason", "durationMs", "confidence", "model",
                                    "rulesKind", "jevKind", "disagreement", "policyVersion")
            if k in routing and (routing[k] is None or isinstance(routing[k], (str, int, float)))
        }

    async def send(event):
        heartbeat.touch()
        await emit(event)

    def done_meta(duration_ms: int, structured: bool):
        return {
            "requestId": request_id, "sessionId": session_id, "conversationId": conversation_id,
            "durationMs": duration_ms, "firstTextMs": metrics["first_text_ms"],
            "toolCalls": metrics["tool_calls"], "structured": structured, "engine": "deepseek-harness",
        }

    try:
        await send({"type": "run", "text": "started", "meta": {
            "requestId": request_id, "sessionId": session_id, "conversationId": conversation_id, "engine": "deepseek-harness",
        }})
        await send({"type": "status", "text": "正在确认问题边界…"})
        heartbeat.start()

        last_user = ""
        for message in body.get("messages") if isinstance(body.get("messages"), list) else []:
            if isinstance(message, dict) and message.get("role") == "user":
                last_user = str(message.get("content") or "")
        if promptkit.is_model_identity_question(last_user):
            metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
            await send({"type": "text", "text": promptkit.public_identity_answer(lang)})
            duration_ms = int((time.monotonic() - t0) * 1000)
            await send({"type": "done", "text": "", "meta": done_meta(duration_ms, False)})
            run_log.update({"status": "ok", "duration_ms": duration_ms, "first_text_ms": metrics["first_text_ms"], "tool_calls": 0, "structured": False})
            return

        if _should_use_direct_fast_path(body, intent, last_user):
            try:
                await _run_direct_llm(client, body, lang, send, metrics, output_parts, run_log, t0)
                if "".join(output_parts).strip():
                    duration_ms = int((time.monotonic() - t0) * 1000)
                    await send({"type": "done", "text": "", "meta": done_meta(duration_ms, False)})
                    run_log.update({"status": "ok", "duration_ms": duration_ms,
                                    "first_text_ms": metrics["first_text_ms"], "tool_calls": 0, "structured": False})
                    return
            except asyncio.CancelledError:
                raise
            except Exception:
                # 仅在未输出任何正文时透明回退到 Harness
                if output_parts:
                    raise

        harness_session = "run-" + "".join(c for c in request_id if c.isalnum() or c in "_.:-")[:110]
        research = None
        if intent == "future":
            await send({"type": "status", "text": "正在检索公开资料…"})
            metrics["tool_calls"] += 1
            context = body.get("context") if isinstance(body.get("context"), dict) else {}
            rq = context.get("researchQuestion")
            research_t0 = time.monotonic()
            research = await collect_research(body.get("messages") or [], rq if isinstance(rq, str) else None)
            run_log.update({"research_ms": int((time.monotonic() - research_t0) * 1000),
                            "research_status": research["status"], "retrieved_sources": len(research["sources"])})
            await send({"type": "status", "text": "资料已取得，正在分析可能路径…" if research["sources"] else "联网资料暂不可得，正在整理待核实的情景判断…"})

        payload = {"prompt": promptkit.build_run_prompt(body, research=research), "sessionId": harness_session, "intent": intent}
        async with client.stream(
            "POST", HARNESS_URL + "/run", headers={"Authorization": f"Bearer {TOKEN}"},
            json=payload, timeout=httpx.Timeout(connect=10.0, read=MAX_SECONDS, write=30.0, pool=30.0),
        ) as response:
            if response.status_code != 200:
                detail = (await response.aread()).decode("utf-8", "ignore")[:500]
                raise ProviderError(f"DeepSeek Harness HTTP {response.status_code}: {detail}")
            saw_done = False
            async for raw in response.aiter_lines():
                if not raw.strip():
                    continue
                try:
                    event = json.loads(raw)
                except json.JSONDecodeError:
                    continue
                kind = event.get("type")
                if kind in ("text", "text_replace"):
                    text = str(event.get("text") or "")
                    if kind == "text_replace":
                        output_parts.clear()
                    if text or kind == "text_replace":
                        if metrics["first_text_ms"] is None:
                            metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
                        output_parts.append(text)
                        await send({"type": kind, "text": text})
                elif kind == "thinking":
                    if text := str(event.get("text") or ""):
                        await send({"type": "thinking", "text": text})
                elif kind == "tool":
                    metrics["tool_calls"] += 1
                    status = promptkit.tool_status(str(event.get("name") or ""))
                    if status != metrics["last_status"]:
                        metrics["last_status"] = status
                        await send({"type": "status", "text": status})
                elif kind == "status":
                    await send({"type": "status", "text": str(event.get("text") or "")})
                elif kind == "error":
                    _apply_harness_meta(run_log, event.get("meta"))
                    raise ProviderError(str(event.get("text") or "DeepSeek Harness failed"))
                elif kind == "done":
                    _apply_harness_meta(run_log, event.get("meta"))
                    saw_done = True
            if not saw_done:
                raise ProviderError("DeepSeek Harness stream ended without done")

        full_text = "".join(output_parts).strip()
        if not full_text:
            raise ProviderError("DeepSeek Harness returned empty output")

        header = futurecard.extract_future_header(full_text) if intent == "future" else None
        if intent == "future" and not header:
            run_log["repair_used"] = True
            repair_t0 = time.monotonic()
            await send({"type": "status", "text": "正在校准结论结构…"})
            repair_response = await client.post(
                HARNESS_URL + "/run", headers={"Authorization": f"Bearer {TOKEN}"},
                json={"prompt": futurecard.repair_prompt(lang, full_text, research), "sessionId": harness_session + "-repair"},
                timeout=httpx.Timeout(connect=10.0, read=45.0, write=30.0, pool=30.0),
            )
            run_log["repair_ms"] = int((time.monotonic() - repair_t0) * 1000)
            if repair_response.status_code == 200:
                repair_parts: list[str] = []
                for raw in repair_response.text.splitlines():
                    try:
                        ev = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if ev.get("type") == "text_replace":
                        repair_parts = [str(ev.get("text") or "")]
                    elif ev.get("type") == "text":
                        repair_parts.append(str(ev.get("text") or ""))
                    elif ev.get("type") in ("done", "error"):
                        _apply_harness_meta(run_log, ev.get("meta"))
                header = futurecard.extract_future_header("".join(repair_parts))
        if intent == "future" and not header:
            header = futurecard.fallback_future_header(full_text, lang)
        if header and research is not None:
            header = ground_header(header, research, lang)
        if header:
            await send({"type": "result", "text": "", "data": header})

        duration_ms = int((time.monotonic() - t0) * 1000)
        await send({"type": "done", "text": "", "meta": done_meta(duration_ms, bool(header))})
        run_log.update({"status": "ok", "duration_ms": duration_ms, "first_text_ms": metrics["first_text_ms"],
                        "tool_calls": metrics["tool_calls"], "structured": bool(header)})
    except asyncio.CancelledError:
        run_log.update({"status": "cancelled", "duration_ms": int((time.monotonic() - t0) * 1000),
                        "first_text_ms": metrics["first_text_ms"], "tool_calls": metrics["tool_calls"]})
        raise
    except Exception as exc:
        run_log.update({
            "status": "timeout" if isinstance(exc, (TimeoutError, asyncio.TimeoutError)) else "error",
            "duration_ms": int((time.monotonic() - t0) * 1000), "first_text_ms": metrics["first_text_ms"],
            "tool_calls": metrics["tool_calls"], "error": str(exc)[:300],
        })
        raise
    finally:
        heartbeat.stop()
        append_run_log(run_log)


__all__ = ["run_harness_loop"]
