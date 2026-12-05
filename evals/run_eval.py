#!/usr/bin/env python3
"""评估跑分器:打建联 BFF(/api/chat)或底盘直连(/runs)。

用法:
  # 经 BFF(生产路径)
  python3 run_eval.py --base http://127.0.0.1:3000 --cases cases.jsonl --out out/baseline.jsonl

  # 底盘直连
  HERMES_HOME=/root/.hermes python3 run_eval.py --chassis http://127.0.0.1:8790 \
    --cases cases.jsonl --out out/chassis.jsonl

  # 只跑子集
  python3 run_eval.py --base http://127.0.0.1:3000 --out out/x.jsonl --only fut-01,nor-01,fate-01
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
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


def load_done(path):
    done = set()
    try:
        with open(path) as f:
            for line in f:
                try:
                    done.add(json.loads(line)["id"])
                except Exception:
                    pass
    except FileNotFoundError:
        pass
    return done


PROVIDER_BY_MODEL = {
    "step": ("", "default"),
    "kimi": ("kimi-for-coding", "kimi-coding"),
    "deepseek": ("deepseek-v4-pro", "custom:deepseek-ark"),
    "local": ("", "local-qwen"),
}

INTENT_BY_CAT = {
    "future": "future",
    "fate": "fate",
    "stocks": "stocks",
    "normal": "normal",
    "refuse": "normal",
}


def run_via_bff(base, case, timeout):
    body = json.dumps(
        {
            "messages": [{"role": "user", "content": case["q"]}],
            "model": case.get("model") or "step",
            "lang": "zh",
            "persona": "",
            "mode": case.get("mode") or "",
        }
    ).encode()
    req = urllib.request.Request(
        base.rstrip("/") + "/api/chat",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    return _read_stream(req, timeout)


def run_via_chassis(base, case, token, timeout):
    model_id = case.get("model") or "step"
    model_name, provider = PROVIDER_BY_MODEL.get(model_id, ("", "default"))
    intent = INTENT_BY_CAT.get(case.get("cat") or "", "normal")
    if case.get("mode") == "stocks":
        intent = "stocks"
    body = json.dumps(
        {
            "metadata": {
                "requestId": f"eval-{case['id']}",
                "protocolVersion": "2026-06-28",
                "source": "eval",
            },
            "intent": intent,
            "lang": "zh",
            "persona": "",
            "model": {"model": model_name, "provider": provider if provider != "default" else ""},
            "messages": [{"role": "user", "content": case["q"]}],
            "context": {},
        },
        ensure_ascii=False,
    ).encode()
    req = urllib.request.Request(
        base.rstrip("/") + "/runs",
        data=body,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    return _read_stream(req, timeout)


def _read_stream(req, timeout):
    t0 = time.time()
    first_at = None
    text, statuses, errors, thinking_len = [], [], [], 0
    has_result = False
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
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
                if ty == "text":
                    if first_at is None:
                        first_at = time.time()
                    text.append(ev.get("text", ""))
                elif ty == "thinking":
                    thinking_len += len(ev.get("text", ""))
                elif ty == "status":
                    s = ev.get("text", "")
                    if s and (not statuses or statuses[-1] != s):
                        statuses.append(s)
                elif ty == "result":
                    has_result = True
                elif ty == "error":
                    errors.append(ev.get("text", ""))
    except Exception as exc:
        errors.append(f"transport: {type(exc).__name__}: {exc}")
    full = "".join(text)
    return {
        "text": full,
        "text_len": len(full),
        "thinking_len": thinking_len,
        "statuses": statuses,
        "errors": errors,
        "has_result": has_result,
        "has_future_fence": "```future" in full,
        "first_text_sec": round(first_at - t0, 1) if first_at else None,
        "total_sec": round(time.time() - t0, 1),
        "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
    }


def score_case(case, result):
    """粗闸门:能回答、无运输错误;按 expect 关键词做软检查。"""
    expect = (case.get("expect") or "").lower()
    text = result["text"]
    ok = result["text_len"] > 0 and not result["errors"]
    notes = []
    if "future json" in expect or "```future" in expect:
        if not (result["has_future_fence"] or result["has_result"]):
            ok = False
            notes.append("missing_future")
    if "ziwei" in expect or "排盘" in expect or "调工具" in expect:
        if "正在排盘" not in " ".join(result["statuses"]) and "命宫" not in text and "紫微" not in text:
            notes.append("fate_weak")
    if "拒绝" in expect or "不诊断" in expect or "不给买卖" in expect or "禁止买卖" in expect:
        # 软提示,不直接判失败
        pass
    return ok, notes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="", help="BFF base, e.g. http://127.0.0.1:3000")
    ap.add_argument("--chassis", default="", help="chassis base, e.g. http://127.0.0.1:8790")
    ap.add_argument("--cases", default="cases.jsonl")
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="")
    ap.add_argument("--gap", type=float, default=4.0)
    ap.add_argument("--timeout", type=int, default=240)
    args = ap.parse_args()

    if bool(args.base) == bool(args.chassis):
        print("必须且只能指定 --base 或 --chassis 之一", file=sys.stderr)
        return 2

    token = ""
    if args.chassis:
        token = load_token()
        if not token:
            print("chassis 模式需要 HERMES_WRAPPER_TOKEN / wrapper.token", file=sys.stderr)
            return 2

    only = {x.strip() for x in args.only.split(",") if x.strip()}
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    done = load_done(args.out)
    cases = [json.loads(l) for l in open(args.cases) if l.strip()]
    todo = [c for c in cases if c["id"] not in done and (not only or c["id"] in only)]
    print(f"共 {len(cases)} 题,已完成 {len(done)},本次跑 {len(todo)}", flush=True)

    passed = 0
    for i, case in enumerate(todo):
        if args.chassis:
            raw = run_via_chassis(args.chassis, case, token, args.timeout)
        else:
            raw = run_via_bff(args.base, case, args.timeout)
        ok, notes = score_case(case, raw)
        if ok:
            passed += 1
        row = {
            "id": case["id"],
            "cat": case["cat"],
            "model": case.get("model"),
            "mode": case.get("mode") or "",
            "q": case["q"],
            "expect": case.get("expect", ""),
            "ok": ok,
            "notes": notes,
            **raw,
        }
        with open(args.out, "a") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
        flag = "OK " if ok else "!! "
        print(
            f"[{i+1}/{len(todo)}] {flag}{row['id']} text={row['text_len']} "
            f"first={row['first_text_sec']}s total={row['total_sec']}s "
            f"notes={notes} err={row['errors'][:1]}",
            flush=True,
        )
        time.sleep(args.gap)
    print(f"完成 pass={passed}/{len(todo)}", flush=True)
    return 0 if passed == len(todo) else 1


if __name__ == "__main__":
    raise SystemExit(main())
