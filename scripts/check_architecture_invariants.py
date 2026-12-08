#!/usr/bin/env python3
"""Executable architecture & boundary invariant checker for future-simulator.

Replaces prose-only rules in apps/web/docs/hermes-architecture.md and service
READMEs with deterministic CI-enforceable checks (Python 3.9+ stdlib only).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps" / "web"
HARNESS = ROOT / "services" / "harness"


def collect_ts_files(base: Path) -> list[Path]:
    return [
        p for p in sorted(base.rglob("*"))
        if p.is_file()
        and p.suffix in {".ts", ".tsx", ".mjs", ".js"}
        and "node_modules" not in p.parts
        and ".next" not in p.parts
    ]


def check_invariants(*, check_doc_hygiene: bool = False) -> list[str]:
    errors: list[str] = []

    # 1. No Hermes ACP / :8788 / ~/.hermes/SOUL.md coupling in apps/web or services/harness
    for base in (WEB, HARNESS):
        for p in collect_ts_files(base):
            if "__tests__" in p.parts or p.name.endswith(".test.ts") or p.name.endswith(".test.mjs"):
                continue
            txt = p.read_text(encoding="utf-8", errors="replace")
            if "127.0.0.1:8788" in txt or "localhost:8788" in txt:
                errors.append(f"Legacy Hermes ACP port 8788 referenced in {p.relative_to(ROOT)}")
            if ".hermes/SOUL.md" in txt:
                errors.append(f"Direct ~/.hermes/SOUL.md coupling in {p.relative_to(ROOT)}")

    # 2. Harness cordis-sdk.yml sandbox invariants (no bash/fs/pty/identity leaks)
    cordis = HARNESS / "cordis-sdk.yml"
    if not cordis.is_file():
        errors.append("Missing services/harness/cordis-sdk.yml")
    else:
        c_txt = cordis.read_text(encoding="utf-8")
        for required_line in (
            "mode: read-only",
            "includeHarnessIdentity: false",
            "includeRuntimeContext: false",
        ):
            if required_line not in c_txt:
                errors.append(f"services/harness/cordis-sdk.yml missing required isolation setting: {required_line}")
        for disabled_id in ("persistent-bash", "terminal-bash", "pty", "tool-fs"):
            if not re.search(rf"(?m)^-\s*id:\s*{disabled_id}\s*\n\s*disabled:\s*true\b", c_txt):
                errors.append(f"services/harness/cordis-sdk.yml must disable {disabled_id}")

    # 3. SUPABASE_SERVICE_ROLE_KEY must never appear in client components/hooks
    for p in collect_ts_files(WEB):
        txt = p.read_text(encoding="utf-8", errors="replace")
        is_client = (
            txt.lstrip().startswith(('"use client"', "'use client'"))
            or "components" in p.parts
            or "hooks" in p.parts
        )
        if is_client and "SUPABASE_SERVICE_ROLE_KEY" in txt:
            errors.append(f"SUPABASE_SERVICE_ROLE_KEY leaked into client module {p.relative_to(ROOT)}")

    # 4. /admin config requires all 4 env vars
    admin_ts = WEB / "lib" / "admin.ts"
    if not admin_ts.is_file():
        errors.append("Missing apps/web/lib/admin.ts")
    else:
        a_txt = admin_ts.read_text(encoding="utf-8")
        for var in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_PASSWORD", "ADMIN_SESSION_SECRET"):
            if var not in a_txt:
                errors.append(f"apps/web/lib/admin.ts missing required env gate: {var}")

    # 5. /api/chat BFF tracing IDs & anonymous privacy (no direct Supabase persistence)
    chat_route = WEB / "app" / "api" / "chat" / "route.ts"
    if not chat_route.is_file():
        errors.append("Missing apps/web/app/api/chat/route.ts")
    else:
        r_txt = chat_route.read_text(encoding="utf-8")
        for field in ("requestId", "sessionId", "conversationId"):
            if field not in r_txt:
                errors.append(f"apps/web/app/api/chat/route.ts missing tracing field: {field}")
        if re.search(r'from\s+["\'][^"\']*supabase', r_txt):
            errors.append("apps/web/app/api/chat/route.ts must not import Supabase directly (anonymous prompt isolation)")

    # 6. Image URL allowlist in apps/web/lib/hermes.ts (raster-only data:image + SVG/breakout rejection)
    hermes_ts = WEB / "lib" / "hermes.ts"
    if hermes_ts.is_file():
        h_txt = hermes_ts.read_text(encoding="utf-8")
        if "sanitizeMediaUrl" not in h_txt or "png|jpeg|jpg|webp|gif" not in h_txt or "MAX_MEDIA_URL_BYTES" not in h_txt:
            errors.append("apps/web/lib/hermes.ts must enforce raster-only sanitizeMediaUrl with UTF-8 byte cap")

    # 8. Doc hygiene check: zero stale/host-specific paths or retired Hermes config instructions
    if check_doc_hygiene:
        for md in sorted(ROOT.rglob("*.md")):
            if "node_modules" in md.parts or ".next" in md.parts or "personas" in md.parts or md.name == "SOUL.md":
                continue
            txt = md.read_text(encoding="utf-8", errors="replace")
            for forbidden in ("/Users/steve", "/root/jianlian", "/root/longbridge-mcp", "/root/future-sim-wrapper.py", "~/.hermes/config.yaml", "/opt/chassis/venv"):
                if forbidden in txt:
                    errors.append(f"Stale/host-specific reference `{forbidden}` in {md.relative_to(ROOT)}")

    return errors


def main() -> int:
    check_docs = "--check-docs" in sys.argv
    errors = check_invariants(check_doc_hygiene=check_docs)
    if errors:
        for err in errors:
            print(f"[INVARIANT FAIL] {err}", file=sys.stderr)
        return 1
    print("OK: all architecture invariants passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
