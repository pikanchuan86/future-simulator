#!/usr/bin/env python3
"""对比两份 eval jsonl,输出简表。"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def load(path):
    rows = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        rows[row["id"]] = row
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--a", required=True, help="baseline jsonl")
    ap.add_argument("--b", required=True, help="chassis jsonl")
    ap.add_argument("--label-a", default="baseline")
    ap.add_argument("--label-b", default="chassis")
    args = ap.parse_args()
    a, b = load(args.a), load(args.b)
    ids = sorted(set(a) | set(b))
    print(f"id\t{args.label_a}_ok\t{args.label_b}_ok\t{args.label_a}_sec\t{args.label_b}_sec\tnotes")
    a_pass = b_pass = both = 0
    for i in ids:
        ra, rb = a.get(i), b.get(i)
        ao = ra.get("ok") if ra else None
        bo = rb.get("ok") if rb else None
        if ao:
            a_pass += 1
        if bo:
            b_pass += 1
        if ao and bo:
            both += 1
        notes = []
        if ra and rb:
            if ao and not bo:
                notes.append("REGRESS")
            if (not ao) and bo:
                notes.append("IMPROVE")
            if rb.get("notes"):
                notes.extend(rb["notes"])
        print(
            f"{i}\t{ao}\t{bo}\t{ra.get('total_sec') if ra else '-'}\t"
            f"{rb.get('total_sec') if rb else '-'}\t{','.join(notes)}"
        )
    print(
        f"\nsummary {args.label_a}={a_pass}/{len(a)} "
        f"{args.label_b}={b_pass}/{len(b)} both_ok={both}"
    )
    # 闸门:chassis 不得明显低于 baseline(允许少 1 题波动)
    if len(a) and b_pass + 1 < a_pass:
        print("GATE FAIL: chassis below baseline", file=sys.stderr)
        return 1
    print("GATE OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
