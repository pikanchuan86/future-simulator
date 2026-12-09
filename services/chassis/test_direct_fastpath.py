"""Tests for Chassis direct-oMLX fast path and KV-cache prefix routing."""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
import harness_loop
import settings


class DirectFastPathTests(unittest.IsolatedAsyncioTestCase):
    async def test_ziwei_uses_direct_omlx_and_captures_cached_tokens(self):
        seen_urls = []
        seen_payloads = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_urls.append(str(request.url))
            seen_payloads.append(json.loads(request.content.decode()))
            sse = (
                'data: {"choices":[{"delta":{"content":"命宫稳健，"}}]}\n\n'
                'data: {"choices":[{"delta":{"content":"今年利外拓。"}}]}\n\n'
                'data: {"choices":[],"usage":{"prompt_tokens":900,"prompt_tokens_details":{"cached_tokens":720}}}\n\n'
                'data: [DONE]\n\n'
            )
            return httpx.Response(200, content=sse.encode(), headers={"content-type": "text/event-stream"})

        events = []
        logs = []
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with (
                mock.patch.object(settings, "DIRECT_LLM_BASE", "http://127.0.0.1:8805/v1"),
                mock.patch.object(settings, "DIRECT_LLM_MODEL", "qwen4-35b-a3b"),
                mock.patch.object(harness_loop, "append_run_log", side_effect=logs.append),
            ):
                await harness_loop.run_harness_loop(
                    client,
                    {
                        "intent": "normal",
                        "lang": "zh",
                        "system": "【紫微天机专业解盘模式】全盘十二宫静态总览",
                        "messages": [{"role": "user", "content": "解读命宫"}],
                        "metadata": {"requestId": "req-ziwei-1", "ziweiMode": True},
                    },
                    lambda ev: self._collect(events, ev),
                )

        self.assertEqual(seen_urls, ["http://127.0.0.1:8805/v1/chat/completions"])
        self.assertEqual(seen_payloads[0]["messages"][0]["role"], "system")
        self.assertIn("紫微天机专业解盘模式", seen_payloads[0]["messages"][0]["content"])
        texts = "".join(e["text"] for e in events if e["type"] == "text")
        self.assertEqual(texts, "命宫稳健，今年利外拓。")
        self.assertTrue(any(e["type"] == "done" for e in events))
        self.assertEqual(logs[-1]["worker"], "direct-omlx")
        self.assertEqual(logs[-1]["cached_tokens"], 720)

    def test_realtime_and_future_stay_on_harness(self):
        with mock.patch.object(settings, "DIRECT_LLM_BASE", "http://127.0.0.1:8805/v1"):
            self.assertFalse(
                harness_loop._should_use_direct_fast_path(
                    {"intent": "future", "messages": []}, "future", "未来三年AI怎么发展"
                )
            )
            self.assertFalse(
                harness_loop._should_use_direct_fast_path(
                    {"intent": "normal", "messages": []}, "normal", "今天有什么最新科技新闻？"
                )
            )
            self.assertTrue(
                harness_loop._should_use_direct_fast_path(
                    {"intent": "normal", "messages": []}, "normal", "用一句话解释什么是复盘"
                )
            )

    async def _collect(self, events, ev):
        events.append(ev)


if __name__ == "__main__":
    unittest.main()
