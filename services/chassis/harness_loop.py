"""Jianlian event adapter for the DeepSeek Harness runtime."""

import asyncio
import json
import time
import uuid

import httpx

import futurecard
import promptkit
from research import collect_research, ground_header
from providers import ProviderError
from runlog import append_run_log
from settings import HARNESS_MODEL, HARNESS_SERVICE_TIER, HARNESS_URL, MAX_SECONDS, TOKEN


def utc_now():
    import datetime

    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _apply_harness_meta(run_log: dict, meta: object) -> None:
    if not isinstance(meta, dict):
        return
    upstream_model = meta.get("upstreamModel")
    if isinstance(upstream_model, str) and upstream_model.strip():
        run_log["model"] = upstream_model.strip()[:120]
    upstream_provider = meta.get("upstreamProvider")
    if isinstance(upstream_provider, str) and upstream_provider.strip():
        run_log["upstream_provider"] = upstream_provider.strip()[:60]
    if isinstance(meta.get("fallbackUsed"), bool):
        run_log["fallback_used"] = bool(run_log.get("fallback_used")) or meta["fallbackUsed"]
    if isinstance(meta.get("llmCalls"), int) and not isinstance(meta.get("llmCalls"), bool):
        run_log["llm_calls"] = int(run_log.get("llm_calls", 0)) + meta["llmCalls"]
    if isinstance(meta.get("llmMs"), int) and not isinstance(meta.get("llmMs"), bool):
        run_log["llm_ms"] = int(run_log.get("llm_ms", 0)) + meta["llmMs"]


class Heartbeat:
    def __init__(self, emit):
        self._emit = emit
        self._last = time.monotonic()
        self._task = None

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
    started_at = utc_now()
    t0 = time.monotonic()
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    request_id = str(metadata.get("requestId") or uuid.uuid4())
    session_id = str(metadata.get("sessionId") or "")[:80] or None
    conversation_id = str(metadata.get("conversationId") or "")[:80] or None
    intent = str(body.get("intent") or "normal")
    lang = str(body.get("lang") or "zh")
    model_spec = body.get("model") if isinstance(body.get("model"), dict) else {}
    provider_key = str(model_spec.get("provider") or "") or "default"
    metrics = {"first_text_ms": None, "tool_calls": 0, "last_status": ""}
    output_parts = []
    heartbeat = Heartbeat(emit)
    run_log = {
        "request_id": request_id,
        "started_at": started_at,
        "intent": intent,
        "model": HARNESS_MODEL,
        "service_tier": HARNESS_SERVICE_TIER or None,
        "provider": provider_key,
        "worker": "deepseek-harness",
        "session_id": session_id,
        "conversation_id": conversation_id,
    }
    routing = metadata.get("intentRouting")
    if isinstance(routing, dict):
        run_log["intent_routing"] = {
            key: routing[key] for key in ("kind", "source", "reason", "durationMs", "confidence", "model",
                                         "rulesKind", "jevKind", "disagreement", "policyVersion")
            if key in routing and (routing[key] is None or isinstance(routing[key], (str, int, float)))
        }

    async def send(event):
        heartbeat.touch()
        await emit(event)

    try:
        await send(
            {
                "type": "run",
                "text": "started",
                "meta": {
                    "requestId": request_id,
                    "sessionId": session_id,
                    "conversationId": conversation_id,
                    "engine": "deepseek-harness",
                },
            }
        )
        await send({"type": "status", "text": "正在确认问题边界…"})
        heartbeat.start()

        last_user = ""
        for message in body.get("messages") if isinstance(body.get("messages"), list) else []:
            if isinstance(message, dict) and message.get("role") == "user":
                last_user = str(message.get("content") or "")
        if promptkit.is_model_identity_question(last_user):
            answer = promptkit.public_identity_answer(lang)
            metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
            await send({"type": "text", "text": answer})
            duration_ms = int((time.monotonic() - t0) * 1000)
            await send(
                {
                    "type": "done",
                    "text": "",
                    "meta": {
                        "requestId": request_id,
                        "sessionId": session_id,
                        "conversationId": conversation_id,
                        "durationMs": duration_ms,
                        "firstTextMs": metrics["first_text_ms"],
                        "toolCalls": 0,
                        "structured": False,
                        "engine": "deepseek-harness",
                    },
                }
            )
            run_log.update(
                {
                    "status": "ok",
                    "duration_ms": duration_ms,
                    "first_text_ms": metrics["first_text_ms"],
                    "tool_calls": 0,
                    "structured": False,
                }
            )
            return

        # The BFF already supplies bounded conversation history. A fresh Harness session
        # per request avoids duplicating that history in its durable session log.
        harness_session = "run-" + "".join(
            char for char in request_id if char.isalnum() or char in "_.:-"
        )[:110]
        research = None
        if intent == "future":
            await send({"type": "status", "text": "正在检索公开资料…"})
            metrics["tool_calls"] += 1
            context = body.get("context") if isinstance(body.get("context"), dict) else {}
            research_question = context.get("researchQuestion")
            research_t0 = time.monotonic()
            research = await collect_research(body.get("messages") or [],
                                              research_question if isinstance(research_question, str) else None)
            run_log["research_ms"] = int((time.monotonic() - research_t0) * 1000)
            run_log["research_status"] = research["status"]
            run_log["retrieved_sources"] = len(research["sources"])
            await send({"type": "status", "text": (
                "资料已取得，正在分析可能路径…" if research["sources"]
                else "联网资料暂不可得，正在整理待核实的情景判断…"
            )})
        payload = {
            "prompt": promptkit.build_run_prompt(body, research=research),
            "sessionId": harness_session,
            "intent": intent,
        }
        async with client.stream(
            "POST",
            HARNESS_URL + "/run",
            headers={"Authorization": f"Bearer {TOKEN}"},
            json=payload,
            timeout=httpx.Timeout(connect=10.0, read=MAX_SECONDS, write=30.0, pool=30.0),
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
                    text = str(event.get("text") or "")
                    if text:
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
                HARNESS_URL + "/run",
                headers={"Authorization": f"Bearer {TOKEN}"},
                json={"prompt": futurecard.repair_prompt(lang, full_text, research), "sessionId": harness_session + "-repair"},
                timeout=httpx.Timeout(connect=10.0, read=45.0, write=30.0, pool=30.0),
            )
            run_log["repair_ms"] = int((time.monotonic() - repair_t0) * 1000)
            if repair_response.status_code == 200:
                repair_parts = []
                for raw in repair_response.text.splitlines():
                    try:
                        repair_event = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if repair_event.get("type") == "text_replace":
                        repair_parts = [str(repair_event.get("text") or "")]
                    elif repair_event.get("type") == "text":
                        repair_parts.append(str(repair_event.get("text") or ""))
                    elif repair_event.get("type") in ("done", "error"):
                        _apply_harness_meta(run_log, repair_event.get("meta"))
                header = futurecard.extract_future_header("".join(repair_parts))
        if intent == "future" and not header:
            header = futurecard.fallback_future_header(full_text, lang)
        if header and research is not None:
            header = ground_header(header, research, lang)
        if header:
            await send({"type": "result", "text": "", "data": header})

        duration_ms = int((time.monotonic() - t0) * 1000)
        await send(
            {
                "type": "done",
                "text": "",
                "meta": {
                    "requestId": request_id,
                    "sessionId": session_id,
                    "conversationId": conversation_id,
                    "durationMs": duration_ms,
                    "firstTextMs": metrics["first_text_ms"],
                    "toolCalls": metrics["tool_calls"],
                    "structured": bool(header),
                    "engine": "deepseek-harness",
                },
            }
        )
        run_log.update(
            {
                "status": "ok",
                "duration_ms": duration_ms,
                "first_text_ms": metrics["first_text_ms"],
                "tool_calls": metrics["tool_calls"],
                "structured": bool(header),
            }
        )
    except asyncio.CancelledError:
        run_log.update({"status": "cancelled", "duration_ms": int((time.monotonic() - t0) * 1000),
                        "first_text_ms": metrics["first_text_ms"], "tool_calls": metrics["tool_calls"]})
        raise
    except Exception as exc:
        run_log.update(
            {
                "status": "timeout" if isinstance(exc, (TimeoutError, asyncio.TimeoutError)) else "error",
                "duration_ms": int((time.monotonic() - t0) * 1000),
                "first_text_ms": metrics["first_text_ms"],
                "tool_calls": metrics["tool_calls"],
                "error": str(exc)[:300],
            }
        )
        raise
    finally:
        heartbeat.stop()
        append_run_log(run_log)


__all__ = ["run_harness_loop"]
