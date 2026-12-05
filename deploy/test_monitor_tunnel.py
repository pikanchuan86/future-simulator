import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from monitor_tunnel import (
    decide,
    probe,
    probe_readiness,
    probe_tunnel_requests,
    read_tunnel_log_state,
)


class TunnelMonitorTests(unittest.TestCase):
    def test_probe_identifies_itself_and_checks_connector_readiness(self):
        opener = MagicMock()
        response = opener.open.return_value.__enter__.return_value
        response.status = 200
        with patch('monitor_tunnel.urllib.request.build_opener', return_value=opener), patch('monitor_tunnel.json.load') as load:
            load.return_value = {'status': 200, 'readyConnections': 4}
            self.assertTrue(probe('http://127.0.0.1:20241/ready', 5, readiness=True))
            self.assertEqual(probe_readiness('http://127.0.0.1:20241/ready', 5), 4)
            request = opener.open.call_args.args[0]
            self.assertEqual(request.get_header('User-agent'), 'JianlianHealthMonitor/1.0')
            load.return_value = {'status': 200, 'readyConnections': 0}
            self.assertFalse(probe('http://127.0.0.1:20241/ready', 5, readiness=True))
            self.assertEqual(probe_readiness('http://127.0.0.1:20241/ready', 5), 0)

    def test_probe_tunnel_requests_parses_prometheus_counter(self):
        opener = MagicMock()
        response = opener.open.return_value.__enter__.return_value
        response.status = 200
        response.read.return_value = b"# TYPE cloudflared_tunnel_total_requests counter\ncloudflared_tunnel_total_requests 5829\n"
        with patch('monitor_tunnel.urllib.request.build_opener', return_value=opener):
            self.assertEqual(probe_tunnel_requests('http://127.0.0.1:20241/metrics', 5), 5829)

    def test_read_tunnel_log_state_ignores_origin_errors_and_tracks_edge_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "tunnel.error.log"
            log.write_text(
                "2026-11-24T07:37:03Z INF Registered tunnel connection connIndex=3 location=lax13\n"
                "2026-11-24T08:00:00Z ERR error=\"Unable to reach the origin service: dial tcp [::1]:8801\"\n"
                "2026-11-24T22:11:53Z INF Lost connection with the edge connIndex=1\n"
                "2026-11-24T22:20:12Z WRN Unable to establish connection with Cloudflare edge error=\"TLS handshake\"\n",
                encoding="utf-8",
            )
            parsed = read_tunnel_log_state(log)
            self.assertIsNotNone(parsed["last_registered_at"])
            self.assertIsNotNone(parsed["last_error_at"])
            self.assertGreater(parsed["last_error_at"], parsed["last_registered_at"])

            # After a fresh registration, registration timestamp supersedes the older error.
            log.write_text(
                "2026-11-24T22:20:12Z WRN Unable to establish connection with Cloudflare edge\n"
                "2026-11-24T22:23:51Z INF Registered tunnel connection connIndex=3 location=lax12\n"
                "2026-11-25T01:44:33Z ERR error=\"Unable to reach the origin service: dial tcp [::1]:8801\"\n",
                encoding="utf-8",
            )
            recovered = read_tunnel_log_state(log)
            self.assertGreater(recovered["last_registered_at"], recovered["last_error_at"])

    def test_connected_tunnel_is_not_restarted_on_brief_external_probe_failure(self):
        state, action = decide({"failures": 10}, public_ok=False, origin_ok=True, ready=True, now=10000)
        self.assertNotEqual(action, "restart")
        self.assertEqual(state["failures"], 0)
        self.assertEqual(state["live_failures"], 1)

    def test_active_traffic_prevents_restart_when_local_public_probe_fails(self):
        state = {"live_failures": 5, "total_requests": 100}
        state, action = decide(
            state,
            public_ok=False,
            origin_ok=True,
            ready=True,
            ready_connections=4,
            total_requests=104,
            now=10000,
        )
        self.assertEqual(action, "public-probe-failed-with-active-traffic")
        self.assertEqual(state["live_failures"], 0)
        self.assertEqual(state["total_requests"], 104)

    def test_degraded_or_reconnect_failing_tunnel_restarts_after_three_failures_despite_ready(self):
        # /ready still reports 3 connections, and latest edge error is newer than last registration.
        state = {"total_requests": 500}
        for expected in [
            "waiting-for-degraded-tunnel-failures",
            "waiting-for-degraded-tunnel-failures",
            "restart",
        ]:
            state, action = decide(
                state,
                public_ok=False,
                origin_ok=True,
                ready=True,
                ready_connections=3,
                total_requests=500,
                last_registered_at=1000.0,
                last_error_at=2000.0,
                now=10000,
            )
            self.assertEqual(action, expected)

    def test_zombie_tunnel_claiming_all_ready_restarts_after_six_stalled_failures(self):
        state = {"total_requests": 500}
        for _ in range(5):
            state, action = decide(
                state,
                public_ok=False,
                origin_ok=True,
                ready=True,
                ready_connections=4,
                total_requests=500,
                last_registered_at=3000.0,
                last_error_at=2000.0,
                now=10000,
            )
            self.assertEqual(action, "public-probe-failed-with-live-connections")
        state, action = decide(
            state,
            public_ok=False,
            origin_ok=True,
            ready=True,
            ready_connections=4,
            total_requests=500,
            last_registered_at=3000.0,
            last_error_at=2000.0,
            now=10000,
        )
        self.assertEqual(action, "restart")

    def test_three_failures_and_cooldown_required(self):
        state = {}
        for expected in ["waiting-for-consecutive-failures", "waiting-for-consecutive-failures", "restart"]:
            state, action = decide(state, public_ok=False, origin_ok=True, ready=False, now=10000)
            self.assertEqual(action, expected)
        state["last_restart"] = 9900
        self.assertEqual(decide(state, public_ok=False, origin_ok=True, ready=False, now=10000)[1], "restart-cooldown")

    def test_recovery_and_origin_failure_reset_counters(self):
        for public, origin, expected in [(True, True, "healthy"), (False, False, "origin-unhealthy")]:
            state, action = decide({"failures": 2, "live_failures": 4}, public_ok=public, origin_ok=origin, ready=False, now=10000)
            self.assertEqual(action, expected)
            self.assertEqual(state["failures"], 0)
            self.assertEqual(state["live_failures"], 0)


if __name__ == "__main__":
    unittest.main()
