"""建联底盘(chassis):自有编排 + 薄 agent loop。

对外 NDJSON /chat /runs 契约;step/kimi/deepseek 直连模型 API + MCP。
不再代理 Hermes;未知 provider 显式报错。
"""

import asyncio
import json
import re
import uuid

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from harness_loop import run_harness_loop
from loop import run_loop
from providers import ProviderError
from runlog import append_event_log, recent_events, recent_runs
from settings import (
    ENGINE,
    HARNESS_URL,
    LEGACY_URL,
    LOOP_PROVIDERS,
    MAX_CONCURRENT_RUNS,
    MAX_SECONDS,
    PORT,
    PROXY_PROVIDERS,
    PUBLIC_ENGINE_ERROR,
    PUBLIC_TIMEOUT_ERROR,
    TOKEN,
)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

MODEL_CLIENT = httpx.AsyncClient(
    trust_env=False,
    timeout=httpx.Timeout(connect=10.0, read=180.0, write=30.0, pool=30.0),
)
LEGACY_CLIENT = httpx.AsyncClient(
    trust_env=False,
    timeout=httpx.Timeout(connect=5.0, read=300.0, write=30.0, pool=30.0),
)
RUN_SEMAPHORE = asyncio.Semaphore(MAX_CONCURRENT_RUNS)


async def proxy_runs(envelope: dict):
    """把 run 原样转发给引擎位B(Hermes wrapper),流式回传。"""
    upstream = LEGACY_CLIENT.build_request(
        "POST",
        LEGACY_URL + "/runs",
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
        content=json.dumps(envelope, ensure_ascii=False).encode(),
    )
    response = await LEGACY_CLIENT.send(upstream, stream=True)

    async def body_iter():
        try:
            async for chunk in response.aiter_bytes():
                yield chunk
        finally:
            await response.aclose()

    return StreamingResponse(
        body_iter(),
        status_code=response.status_code,
        media_type="application/x-ndjson; charset=utf-8",
        headers={"Cache-Control": "no-cache, no-transform"},
    )


def authorized(request: Request) -> bool:
    return bool(TOKEN) and request.headers.get("Authorization", "") == f"Bearer {TOKEN}"


def legacy_to_v2(body: dict) -> dict:
    model = str(body.get("model") or "")
    provider = str(body.get("provider") or "")
    return {
        "metadata": {"requestId": str(uuid.uuid4()), "protocolVersion": "legacy-adapter"},
        "intent": str(body.get("intent") or "normal"),
        "lang": str(body.get("lang") or "zh"),
        "persona": str(body.get("persona") or ""),
        "model": {"model": model, "provider": provider},
        "messages": [{"role": "user", "content": str(body.get("prompt") or "")}],
        "context": {},
    }


@app.get("/health")
async def health():
    harness = {"ok": False, "url": HARNESS_URL}
    if ENGINE == "deepseek-harness":
        try:
            response = await MODEL_CLIENT.get(HARNESS_URL + "/health", timeout=3.0)
            harness = response.json()
        except Exception as exc:
            harness = {"ok": False, "url": HARNESS_URL, "error": str(exc)[:160]}
    ok = ENGINE != "deepseek-harness" or harness.get("ok") is True
    return JSONResponse({
        "ok": ok,
        "protocol": "runs-v2",
        "engine": ENGINE,
        "harness": harness,
        "loopProviders": sorted(LOOP_PROVIDERS),
        "maxSeconds": MAX_SECONDS,
    }, status_code=200 if ok else 503)


@app.get("/runs/recent")
async def runs_recent(request: Request, limit: int = 100):
    if not authorized(request):
        return JSONResponse({"error": "unauthorized"}, status_code=401)
    return {"runs": recent_runs(limit)}


@app.get("/events/recent")
async def events_recent(request: Request, limit: int = 5000):
    if not authorized(request):
        return JSONResponse({"error": "unauthorized"}, status_code=401)
    return {"events": recent_events(limit)}


@app.post("/events")
async def post_events(request: Request):
    if not authorized(request):
        return Response(status_code=401)
    try:
        body = await request.json()
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    event_name = str(body.get("event_name") or "")[:60]
    if not re.match(r"^[a-z][a-z0-9_]{1,59}$", event_name):
        return JSONResponse({"error": "invalid event"}, status_code=400)
    import datetime

    append_event_log(
        {
            "event_name": event_name,
            "anonymous_id": str(body.get("anonymous_id") or "")[:80] or None,
            "session_id": str(body.get("session_id") or "")[:80] or None,
            "user_id": str(body.get("user_id") or "")[:80] or None,
            "path": str(body.get("path") or "/")[:120],
            "metadata": body.get("metadata") if isinstance(body.get("metadata"), dict) else {},
            "occurred_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
    )
    return JSONResponse({"ok": True}, status_code=202)


@app.post("/image")
@app.get("/image/jobs/{job_id}")
@app.get("/media/{name}")
async def image_removed():
    return JSONResponse(
        {"error": "image generation removed; Hermes engine retired"},
        status_code=410,
    )


async def run_ndjson(envelope: dict):
    """执行薄 loop,产出 NDJSON 行。"""
    queue: asyncio.Queue = asyncio.Queue()
    DONE = object()

    async def emit(event: dict):
        await queue.put(json.dumps(event, ensure_ascii=False) + "\n")

    async def worker():
        try:
            async with asyncio.timeout(MAX_SECONDS), RUN_SEMAPHORE:
                if ENGINE == "deepseek-harness":
                    await run_harness_loop(MODEL_CLIENT, envelope, emit)
                else:
                    await run_loop(MODEL_CLIENT, envelope, emit)
        except (TimeoutError, asyncio.TimeoutError):
            await emit_safe({"type": "error", "text": PUBLIC_TIMEOUT_ERROR})
        except ProviderError as exc:
            await emit_safe(
                {
                    "type": "error",
                    "text": PUBLIC_ENGINE_ERROR,
                    "meta": {"detail": str(exc)[:200]},
                }
            )
        except Exception:
            await emit_safe({"type": "error", "text": PUBLIC_ENGINE_ERROR})
        finally:
            await queue.put(DONE)

    async def emit_safe(event: dict):
        try:
            await queue.put(json.dumps(event, ensure_ascii=False) + "\n")
        except Exception:
            pass

    task = asyncio.create_task(worker())
    try:
        while True:
            item = await queue.get()
            if item is DONE:
                break
            yield item
    finally:
        task.cancel()


@app.post("/runs")
@app.post("/chat")
async def runs(request: Request):
    if not authorized(request):
        return Response(status_code=401)
    raw = await request.body()
    try:
        body = json.loads(raw or b"{}")
    except Exception as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)

    envelope = body if request.url.path == "/runs" else legacy_to_v2(body)
    messages = envelope.get("messages") if isinstance(envelope, dict) else None
    if not isinstance(messages, list) or not any(
        str(m.get("content") or "").strip() for m in messages if isinstance(m, dict)
    ):
        return JSONResponse({"error": "empty messages"}, status_code=400)

    model_spec = envelope.get("model") if isinstance(envelope.get("model"), dict) else {}
    provider_key = str(model_spec.get("provider") or "") or "default"
    if provider_key in PROXY_PROVIDERS:
        # OAuth 登录态 provider(gpt-5.5/grok-4.5)→ 引擎位B
        return await proxy_runs(envelope)
    if provider_key not in LOOP_PROVIDERS:
        return JSONResponse(
            {
                "error": f"unsupported provider: {provider_key}",
                "supported": sorted(LOOP_PROVIDERS | PROXY_PROVIDERS),
            },
            status_code=400,
        )

    return StreamingResponse(
        run_ndjson(envelope),
        media_type="application/x-ndjson; charset=utf-8",
        headers={"Cache-Control": "no-cache, no-transform"},
    )


@app.get("/")
async def root():
    return Response(content="jianlian chassis ok\n", media_type="text/plain; charset=utf-8")


if __name__ == "__main__":
    import uvicorn

    if not TOKEN:
        raise SystemExit("wrapper token is not configured")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
