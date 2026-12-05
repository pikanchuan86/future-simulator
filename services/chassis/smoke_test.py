#!/usr/bin/env python3
"""底盘冒烟:打 /health + 一条短 /runs,打印事件摘要。

用法:
  HERMES_WRAPPER_TOKEN=... python3 smoke_test.py [--base http://127.0.0.1:8790]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import uuid
import urllib.error
import urllib.request
from pathlib import Path


def load_token() -> str:
    token = os.environ.get("HERMES_WRAPPER_TOKEN", "").strip()
    if token:
        return token
    for candidate in (
        Path(os.environ.get("HERMES_HOME", Path.home() / ".hermes")) / "wrapper.token",
        Path("/root/.hermes/wrapper.token"),
    ):
        if candidate.is_file():
            return candidate.read_text(encoding="utf-8").strip()
    return ""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8790")
    ap.add_argument("--provider", default="default")
    ap.add_argument("--intent", default="normal")
    ap.add_argument("--public", action="store_true", help="Use the public /api/chat route without backend credentials")
    ap.add_argument("--assert-grounded", action="store_true")
    ap.add_argument("--output", type=Path)
    ap.add_argument(
        "--prompt",
        default="用一句话解释什么是 MCP 协议。",
    )
    args = ap.parse_args()
    token = "" if args.public else load_token()
    if not token and not args.public:
        print("缺少 HERMES_WRAPPER_TOKEN / wrapper.token", file=sys.stderr)
        return 2

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    opener.addheaders = [("User-Agent", "JianlianSmokeTest/1.0")]
    health = opener.open(args.base.rstrip("/") + ("/" if args.public else "/health"), timeout=25)
    print("health:", health.status if args.public else health.read().decode(), flush=True)

    body = json.dumps(
        {
            "metadata": {"requestId": f"smoke-{uuid.uuid4()}", "protocolVersion": "2026-06-28"},
            "intent": args.intent,
            "lang": "zh",
            "persona": "",
            "model": "kimi" if args.public else {"model": "", "provider": args.provider},
            "sessionId": "health-fix-20260922",
            "conversationId": "health-fix-" + uuid.uuid4().hex,
            "messages": [{"role": "user", "content": args.prompt}],
            "context": {},
        },
        ensure_ascii=False,
    ).encode()
    req = urllib.request.Request(
        args.base.rstrip("/") + ("/api/chat" if args.public else "/runs"),
        data=body,
        headers={
            **({"Authorization": f"Bearer {token}"} if token else {}),
            "Content-Type": "application/json",
        },
        method="POST",
    )
    text_len = 0
    thinking_len = 0
    statuses = []
    errors = []
    events = []
    try:
        with opener.open(req, timeout=180) as resp:
            buf = b""
            while True:
                chunk = resp.read(1)
                if not chunk:
                    break
                buf += chunk
                if chunk != b"\n":
                    continue
                line = buf.decode("utf-8", "ignore").strip()
                buf = b""
                if not line:
                    continue
                try:
                    ev = json.loads(line)
                except Exception:
                    continue
                ty = ev.get("type")
                events.append(ev)
                if ty == "text":
                    text_len += len(ev.get("text") or "")
                    sys.stdout.write(ev.get("text") or "")
                    sys.stdout.flush()
                elif ty == "thinking":
                    thinking_len += len(ev.get("text") or "")
                elif ty == "status":
                    statuses.append(ev.get("text") or "")
                elif ty == "error":
                    errors.append(ev.get("text") or "")
                elif ty in ("run", "done", "result"):
                    print(f"\n[{ty}] {json.dumps(ev, ensure_ascii=False)[:240]}")
    except urllib.error.HTTPError as exc:
        print(f"\nHTTP {exc.code}: {exc.read()[:400]}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"\ntransport: {exc}", file=sys.stderr)
        return 1

    print(
        f"\n--- summary text={text_len} thinking={thinking_len} "
        f"statuses={statuses[:4]} errors={errors}"
    )
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(events, ensure_ascii=False, indent=2), encoding="utf-8")
    done = any(event["type"] == "done" for event in events)
    sources = [source for event in events if event["type"] == "result"
               for source in event.get("data", {}).get("sources", [])]
    print(f"completion={done} grounded_sources={len(sources)}", flush=True)
    return 0 if text_len > 0 and not errors and done and (not args.assert_grounded or sources) else 1


if __name__ == "__main__":
    raise SystemExit(main())
