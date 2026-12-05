import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

import httpx
import app


class HealthTests(unittest.IsolatedAsyncioTestCase):
    async def test_health_reflects_dependency_failure(self):
        for upstream_ok in [True, False]:
            with patch.object(app, "ENGINE", "deepseek-harness"), patch.object(
                app.MODEL_CLIENT, "get", AsyncMock(return_value=httpx.Response(200, json={"ok": upstream_ok}))
            ):
                response = await app.health()
            self.assertEqual(response.status_code, 200 if upstream_ok else 503)
            self.assertEqual(json.loads(response.body)["ok"], upstream_ok)

    async def test_total_deadline_ends_an_unresponsive_stream(self):
        async def blocked(*args):
            await asyncio.sleep(5)
        with patch.object(app, "MAX_SECONDS", .01), patch.object(app, "run_harness_loop", blocked):
            events = [json.loads(line) async for line in app.run_ndjson({})]
        self.assertEqual([e["type"] for e in events], ["error"])


if __name__ == "__main__":
    unittest.main()
