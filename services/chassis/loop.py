"""薄 agent loop:一次 run 的完整执行。

事件协议与 wrapper.ACPWorker.run 逐项对齐:
  run(started) → status → thinking/text → [result(future卡)] → done
错误文案、状态文案、遥测字段全部沿用,BFF 无感。
"""

import asyncio
import time
import uuid

import httpx

import futurecard
import promptkit
from providers import ProviderError, stream_turn
from runlog import append_run_log
from settings import (
    MAX_SECONDS,
    MAX_TOOL_ROUNDS,
    PROVIDERS,
    TOOL_TIMEOUT,
)
from tools import ToolError, tools_for_intent


def utc_now():
    import datetime

    return datetime.datetime.now(datetime.timezone.utc).isoformat()


class Heartbeat:
    """12 秒没有任何事件时向前端报一条整理中状态(与 wrapper 一致)。"""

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


async def run_loop(client: httpx.AsyncClient, body: dict, emit) -> None:
    """body = v2 envelope;emit = async fn(dict) 往 NDJSON 流写事件。"""
    started_at = utc_now()
    t0 = time.monotonic()
    deadline = t0 + MAX_SECONDS
    request_id = str((body.get("metadata") or {}).get("requestId") or uuid.uuid4())
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    session_id = str(metadata.get("sessionId") or "")[:80] or None
    conversation_id = str(metadata.get("conversationId") or "")[:80] or None
    intent = str(body.get("intent") or "normal")
    lang = str(body.get("lang") or "zh")
    model_spec = body.get("model") if isinstance(body.get("model"), dict) else {}
    provider_key = str(model_spec.get("provider") or "") or "default"
    cfg = PROVIDERS.get(provider_key) or PROVIDERS["default"]

    metrics = {"first_text_ms": None, "tool_calls": 0, "last_status": ""}
    run_log = {
        "request_id": request_id,
        "started_at": started_at,
        "intent": intent,
        "model": cfg["model"],
        "provider": provider_key,
        "worker": "loop",
        "session_id": session_id,
        "conversation_id": conversation_id,
    }

    heartbeat = Heartbeat(emit)

    async def send(event):
        heartbeat.touch()
        await emit(event)

    async def on_thinking(text):
        await send({"type": "thinking", "text": text})

    output_parts = []

    async def on_text(text):
        if metrics["first_text_ms"] is None:
            metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
        output_parts.append(text)
        await send({"type": "text", "text": text})

    async def silent_text(_text):
        pass

    async def silent_thinking(_text):
        pass

    def remaining():
        return deadline - time.monotonic()

    try:
        await send(
            {
                "type": "run",
                "text": "started",
                "meta": {
                    "requestId": request_id,
                    "sessionId": session_id,
                    "conversationId": conversation_id,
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

        system = promptkit.system_prompt()
        tool_specs, dispatch = await tools_for_intent(intent)
        messages = [{"role": "user", "content": promptkit.build_run_prompt(body)}]

        empty_retries = 1
        for _round in range(MAX_TOOL_ROUNDS + 1):
            if remaining() <= 5:
                raise TimeoutError(f"Hermes run exceeded {MAX_SECONDS}s")
            turn = await asyncio.wait_for(
                stream_turn(client, cfg, system, messages, tool_specs, on_thinking, on_text),
                timeout=max(5.0, remaining()),
            )
            if not turn.tool_calls:
                # 模型偶发返回全空(无文本无工具):重试一次,而不是当成功收尾
                if not turn.text.strip() and not output_parts and empty_retries > 0 and remaining() > 10:
                    empty_retries -= 1
                    continue
                break
            messages.append(
                {"role": "assistant", "content": turn.text, "tool_calls": turn.tool_calls}
            )
            for call in turn.tool_calls:
                metrics["tool_calls"] += 1
                status = promptkit.tool_status(call["name"])
                if status != metrics["last_status"]:
                    metrics["last_status"] = status
                    await send({"type": "status", "text": status})
                runner = dispatch.get(call["name"])
                if runner is None:
                    result_text = f"错误:工具 {call['name']} 不存在。可用工具:{', '.join(dispatch)}"
                else:
                    try:
                        result_text = await asyncio.wait_for(
                            runner(call["arguments"] or {}),
                            timeout=min(TOOL_TIMEOUT, max(5.0, remaining())),
                        )
                    except (ToolError, asyncio.TimeoutError) as exc:
                        result_text = (
                            f"错误:{exc if isinstance(exc, ToolError) else '工具执行超时'}。"
                            "请如实告知用户这部分数据暂不可得,不要编造。"
                        )
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": call["id"],
                        "name": call["name"],
                        "content": str(result_text)[:30000],
                    }
                )
        if not "".join(output_parts).strip():
            # 轮数耗尽仍无正文(工具连环调用/模型只吐工具请求):强制无工具收尾轮
            if remaining() <= 8:
                raise TimeoutError(f"Hermes run exceeded {MAX_SECONDS}s")
            messages.append(
                {
                    "role": "user",
                    "content": "请基于以上已获得的信息,直接给出最终回答;不要再调用任何工具。",
                }
            )
            await asyncio.wait_for(
                stream_turn(client, cfg, system, messages, [], on_thinking, on_text),
                timeout=max(5.0, remaining()),
            )
            if not "".join(output_parts).strip():
                raise ProviderError(f"{cfg['model']} returned empty output")

        full_text = "".join(output_parts)

        header = futurecard.extract_future_header(full_text) if intent == "future" else None
        if intent == "future" and not header and remaining() > 8:
            await send({"type": "status", "text": "正在校准结论结构…"})
            messages.append({"role": "assistant", "content": full_text[-8000:]})
            messages.append({"role": "user", "content": futurecard.repair_prompt(lang)})
            try:
                repair = await asyncio.wait_for(
                    stream_turn(client, cfg, system, messages, [], silent_thinking, silent_text),
                    timeout=max(5.0, remaining()),
                )
                header = futurecard.extract_future_header(repair.text)
            except Exception:
                header = None
        if intent == "future" and not header:
            header = futurecard.fallback_future_header(full_text, lang)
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


class LoopUnavailable(Exception):
    pass


__all__ = ["run_loop", "ProviderError", "LoopUnavailable"]
