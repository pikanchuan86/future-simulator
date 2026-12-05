"""Monitor the Cloudflare tunnel without flapping on brief blips or staying blind to stale connections."""

import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.request

EXPECTED_HA_CONNECTIONS = 4
DISCONNECTED_FAILURES_TO_RESTART = 3
STALE_LIVE_FAILURES_TO_RESTART = 6
RESTART_COOLDOWN_SECONDS = 1200

_LOG_TS_RE = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+(.*)$")
_METRIC_TOTAL_REQ_RE = re.compile(r"^cloudflared_tunnel_total_requests\s+([0-9]+(?:\.[0-9]+)?)\s*$", re.M)
_EDGE_ERROR_MARKERS = (
    "Unable to establish connection",
    "Lost connection with the edge",
    "Serve tunnel error",
    "Connection terminated",
)


def parse_rfc3339(value):
    try:
        dt = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.timestamp()
    except ValueError:
        return None


def read_tunnel_log_state(log_path, *, max_bytes=65536):
    """Read tail of cloudflared log to find latest edge registration vs edge disconnect error."""
    path = Path(log_path)
    last_registered_at = None
    last_error_at = None
    try:
        with path.open("rb") as fh:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - max_bytes))
            raw = fh.read().decode("utf-8", errors="replace")
    except OSError:
        return {"last_registered_at": None, "last_error_at": None}

    for line in raw.splitlines():
        match = _LOG_TS_RE.match(line)
        if not match:
            continue
        ts = parse_rfc3339(match.group(1))
        if ts is None:
            continue
        msg = match.group(2)
        if "Registered tunnel connection" in msg:
            last_registered_at = ts
        elif any(marker in msg for marker in _EDGE_ERROR_MARKERS):
            last_error_at = ts
    return {"last_registered_at": last_registered_at, "last_error_at": last_error_at}


def decide(
    previous,
    *,
    public_ok,
    origin_ok,
    ready,
    now,
    ready_connections=None,
    total_requests=None,
    last_registered_at=None,
    last_error_at=None,
):
    state = dict(previous)
    prev_requests = state.get("total_requests")
    if total_requests is not None:
        state["total_requests"] = int(total_requests)
    if ready_connections is not None:
        state["ready_connections"] = int(ready_connections)
    if last_registered_at is not None:
        state["last_registered_at"] = float(last_registered_at)
    if last_error_at is not None:
        state["last_error_at"] = float(last_error_at)

    if public_ok:
        state["failures"] = 0
        state["live_failures"] = 0
        state["last_healthy_at"] = float(now)
        return state, "healthy"
    if not origin_ok:
        state["failures"] = 0
        state["live_failures"] = 0
        return state, "origin-unhealthy"

    conn_count = (
        int(ready_connections)
        if ready_connections is not None
        else (EXPECTED_HA_CONNECTIONS if ready else 0)
    )
    traffic_advancing = (
        total_requests is not None
        and isinstance(prev_requests, (int, float))
        and int(total_requests) > int(prev_requests)
    )
    reconnect_failing = last_error_at is not None and (
        last_registered_at is None or float(last_error_at) > float(last_registered_at)
    )

    if not ready or conn_count <= 0:
        state["live_failures"] = 0
        state["failures"] = int(state.get("failures", 0)) + 1
        if state["failures"] < DISCONNECTED_FAILURES_TO_RESTART:
            return state, "waiting-for-consecutive-failures"
        if now - float(state.get("last_restart", 0)) < RESTART_COOLDOWN_SECONDS:
            return state, "restart-cooldown"
        return state, "restart"

    # Real external traffic moved through the tunnel since last check: local outbound probe
    # likely hit a transient hiccup, so do not disrupt a tunnel that is serving users.
    if traffic_advancing:
        state["failures"] = 0
        state["live_failures"] = 0
        return state, "public-probe-failed-with-active-traffic"

    # /ready still reports >= 1 connection, but HA is degraded or edge reconnects have failed
    # after the last successful registration. Do not trust /ready indefinitely.
    if reconnect_failing or conn_count < EXPECTED_HA_CONNECTIONS:
        state["live_failures"] = 0
        state["failures"] = int(state.get("failures", 0)) + 1
        if state["failures"] < DISCONNECTED_FAILURES_TO_RESTART:
            return state, "waiting-for-degraded-tunnel-failures"
        if now - float(state.get("last_restart", 0)) < RESTART_COOLDOWN_SECONDS:
            return state, "restart-cooldown"
        return state, "restart"

    # All HA connections claim ready and no edge error has appeared yet, but public probes keep
    # failing with zero request progress. Absorb brief blips, then restart stale zombie tunnels.
    state["failures"] = 0
    state["live_failures"] = int(state.get("live_failures", 0)) + 1
    if state["live_failures"] < STALE_LIVE_FAILURES_TO_RESTART:
        return state, "public-probe-failed-with-live-connections"
    if now - float(state.get("last_restart", 0)) < RESTART_COOLDOWN_SECONDS:
        return state, "restart-cooldown"
    return state, "restart"


def _open_direct(url, timeout):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    request = urllib.request.Request(url, headers={"User-Agent": "JianlianHealthMonitor/1.0"})
    return opener.open(request, timeout=timeout)


def probe(url, timeout, *, readiness=False):
    # Check the actual public route, independently of shell proxy configuration.
    try:
        with _open_direct(url, timeout) as response:
            if response.status != 200:
                return False
            if readiness:
                data = json.load(response)
                return data.get("status") == 200 and int(data.get("readyConnections", 0)) > 0
            return True
    except Exception:
        return False


def probe_readiness(url, timeout):
    try:
        with _open_direct(url, timeout) as response:
            if response.status != 200:
                return 0
            data = json.load(response)
            if data.get("status") != 200:
                return 0
            return max(0, int(data.get("readyConnections", 0)))
    except Exception:
        return 0


def probe_tunnel_requests(url, timeout):
    try:
        with _open_direct(url, timeout) as response:
            if response.status != 200:
                return None
            body = response.read().decode("utf-8", errors="replace")
            match = _METRIC_TOTAL_REQ_RE.search(body)
            return int(float(match.group(1))) if match else None
    except Exception:
        return None


def main():
    home = Path.home() / ".jianlian"
    state_file = home / "tunnel-monitor-state.json"
    try:
        previous = json.loads(state_file.read_text())
    except (OSError, ValueError):
        previous = {}
    ready_connections = probe_readiness("http://127.0.0.1:20241/ready", 5)
    total_requests = probe_tunnel_requests("http://127.0.0.1:20241/metrics", 5)
    log_state = read_tunnel_log_state(home / "logs/tunnel.error.log")
    state, action = decide(
        previous,
        origin_ok=probe("http://127.0.0.1:3000/", 8),
        ready=ready_connections > 0,
        ready_connections=ready_connections,
        total_requests=total_requests,
        last_registered_at=log_state["last_registered_at"],
        last_error_at=log_state["last_error_at"],
        public_ok=probe(os.environ.get("TUNNEL_PUBLIC_URL", "https://example.com/"), 20),
        now=time.time(),
    )
    if action == "restart":
        restarted = subprocess.run(
            ["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/site.jianlian.tunnel"],
            capture_output=True,
        )
        state["last_restart"] = time.time()
        reason = "stale-connections" if state.get("live_failures", 0) >= STALE_LIVE_FAILURES_TO_RESTART else "three-failures"
        action = f"restarted-after-{reason}" if restarted.returncode == 0 else "restart-failed"
        state["failures"] = 0
        state["live_failures"] = 0
    if action != "healthy" or previous.get("action") not in {None, "healthy"}:
        with (home / "logs/monitor.log").open("a") as log:
            log.write(f"{datetime.datetime.now():%F %T} tunnel monitor: {action}\n")
    state["action"] = action
    temp = state_file.with_suffix(".tmp")
    temp.write_text(json.dumps(state) + "\n")
    temp.replace(state_file)
    print(action)


if __name__ == "__main__":
    main()
