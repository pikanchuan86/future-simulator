import json
import unittest
from unittest.mock import AsyncMock, patch

import httpx
import harness_loop


class StreamCompletionTests(unittest.IsolatedAsyncioTestCase):
    async def run_events(self, turns, intent="normal"):
        events = []
        requests = []

        async def emit(event):
            events.append(event)

        def respond(request):
            requests.append(request)
            return httpx.Response(200, text="\n".join(json.dumps(e) for e in turns[len(requests) - 1]))

        with patch.object(harness_loop, "append_run_log"), patch.object(
            harness_loop, "collect_research", AsyncMock(return_value={"status": "empty", "sources": []})
        ):
            async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
                await harness_loop.run_harness_loop(client, {
                    "intent": intent, "messages": [{"role": "user", "content": "分析产业发展"}],
                }, emit)
        return events

    async def test_replacement_reaches_consumer_and_final_header(self):
        good = '```future\n{"headline":"Successful answer","credibility":"Low","paths":[]}\n```\nSuccess body'
        events = await self.run_events([[
            {"type": "text", "text": "FAILED-PARTIAL"},
            {"type": "text_replace", "text": ""},
            {"type": "text", "text": good},
            {"type": "done"},
        ]], "future")
        text = ""
        for event in events:
            if event["type"] == "text_replace": text = event["text"]
            elif event["type"] == "text": text += event["text"]
        self.assertEqual(text, good)
        self.assertEqual(next(e["data"]["headline"] for e in events if e["type"] == "result"), "Successful answer")
        self.assertEqual(sum(e["type"] == "done" for e in events), 1)

    async def test_repair_uses_replaced_header(self):
        events = await self.run_events([
            [{"type": "text", "text": "A body without a header"}, {"type": "done"}],
            [{"type": "text", "text": '```future\n{"headline":"FAILED","paths":[]}\n```'},
             {"type": "text_replace", "text": '```future\n{"headline":"REPAIRED","credibility":"Low","paths":[]}\n```'},
             {"type": "done"}],
        ], "future")
        self.assertEqual(next(e["data"]["headline"] for e in events if e["type"] == "result"), "REPAIRED")

    async def test_empty_or_failed_attempt_never_completes(self):
        for ending in [{"type": "done"}, {"type": "error", "text": "failed"}]:
            with self.assertRaises(harness_loop.ProviderError):
                await self.run_events([[
                    {"type": "text", "text": "partial"}, {"type": "text_replace", "text": ""}, ending,
                ]])

    async def test_run_log_records_actual_upstream_model_and_timings_without_public_leak(self):
        events = []
        logged = []

        async def emit(event):
            events.append(event)

        turns = [
            [
                {"type": "text", "text": "A body without a header"},
                {"type": "done", "meta": {
                    "upstreamModel": "sensenova-6.8-flash-lite",
                    "upstreamProvider": "sensenova",
                    "fallbackUsed": True,
                    "llmCalls": 1,
                    "llmMs": 4200,
                }},
            ],
            [
                {"type": "text", "text": '```future\n{"headline":"REPAIRED","credibility":"Low","paths":[]}\n```'},
                {"type": "done", "meta": {
                    "upstreamModel": "sensenova-6.8-flash-lite",
                    "upstreamProvider": "sensenova",
                    "fallbackUsed": False,
                    "llmCalls": 1,
                    "llmMs": 1100,
                }},
            ],
        ]
        call_idx = 0

        def respond(_request):
            nonlocal call_idx
            payload = turns[call_idx]
            call_idx += 1
            return httpx.Response(200, text="\n".join(json.dumps(e) for e in payload))

        with patch.object(harness_loop, "append_run_log", side_effect=logged.append), patch.object(
            harness_loop, "collect_research", AsyncMock(return_value={"status": "empty", "sources": []})
        ):
            async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
                await harness_loop.run_harness_loop(client, {
                    "intent": "future", "messages": [{"role": "user", "content": "分析产业发展"}],
                }, emit)

        self.assertEqual(len(logged), 1)
        entry = logged[0]
        self.assertEqual(entry["model"], "sensenova-6.8-flash-lite")
        self.assertEqual(entry["upstream_provider"], "sensenova")
        self.assertTrue(entry["fallback_used"])
        self.assertEqual(entry["llm_calls"], 2)
        self.assertEqual(entry["llm_ms"], 5300)
        self.assertTrue(entry["repair_used"])
        self.assertIn("research_ms", entry)
        self.assertIn("repair_ms", entry)

        done_event = next(e for e in events if e["type"] == "done")
        self.assertNotIn("upstreamModel", done_event["meta"])
        self.assertNotIn("upstreamProvider", done_event["meta"])


if __name__ == "__main__":
    unittest.main()
