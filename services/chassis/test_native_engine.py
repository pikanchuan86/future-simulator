"""Tests for native 3-layer engine (Next -> Chassis -> oMLX without Harness)."""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
import app as chassis_app
import native_engine
import settings
import tools


class NativeEngineTests(unittest.IsolatedAsyncioTestCase):
    async def test_future_mode_collects_research_streams_and_grounds_card(self):
        future_text = (
            '```future\n'
            '{"headline":"本地模型将加速替代轻量化云API","credibility":"较高",'
            '"credibility_reason":"端侧算力提升","horizon":"1-3年",'
            '"paths":[{"name":"加速普及","prob":"高","summary":"本地推理成为常态"}],'
            '"followups":["如何选硬件？"],'
            '"sources":[{"title":"Real Source","url":"https://example.com/ok","published_at":"2026-12-01","supports":"趋势"},'
            '{"title":"Fake","url":"https://invented.invalid/x","published_at":"","supports":"编造"}]}\n'
            '```\n\n当前端侧芯片算力持续突破。'
        )

        def handler(request: httpx.Request) -> httpx.Response:
            sse = f'data: {json.dumps({"choices":[{"delta":{"content":future_text}}]}, ensure_ascii=False)}\n\ndata: [DONE]\n\n'
            return httpx.Response(200, content=sse.encode(), headers={"content-type": "text/event-stream"})

        fake_research = {
            "status": "ok",
            "query": "本地模型发展",
            "sources": [{"title": "Real Source", "url": "https://example.com/ok", "published_at": "2026-12-01", "content": "ok"}],
        }
        events = []
        logs = []
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with (
                mock.patch.object(settings, "DIRECT_LLM_BASE", "http://127.0.0.1:8805/v1"),
                mock.patch.object(settings, "DIRECT_LLM_MODEL", "qwen4-35b-a3b"),
                mock.patch.object(native_engine, "collect_research", mock.AsyncMock(return_value=fake_research)),
                mock.patch.object(native_engine, "append_run_log", side_effect=logs.append),
            ):
                await native_engine.run_native_loop(
                    client,
                    {
                        "intent": "future",
                        "lang": "zh",
                        "messages": [{"role": "user", "content": "未来三年本地大模型会怎么发展？"}],
                        "metadata": {"requestId": "req-future-native"},
                    },
                    lambda ev: self._collect(events, ev),
                )

        results = [e["data"] for e in events if e["type"] == "result"]
        self.assertEqual(len(results), 1)
        # Grounding must strip the invented URL and preserve the retrieved URL
        self.assertEqual([s["url"] for s in results[0]["sources"]], ["https://example.com/ok"])
        self.assertTrue(any(e["type"] == "done" for e in events))
        self.assertEqual(logs[-1]["worker"], "native-omlx")
        self.assertEqual(logs[-1]["status"], "ok")

    async def test_realtime_normal_chat_executes_native_tool_calling_loop(self):
        call_count = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal call_count
            call_count += 1
            body = json.loads(request.content.decode())
            if call_count == 1:
                self.assertIn("tools", body)
                sse = (
                    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function",'
                    '"function":{"name":"web_search","arguments":"{\\"query\\":\\"今日天气\\"}"}}]}}]}\n\n'
                    'data: [DONE]\n\n'
                )
            else:
                self.assertEqual(body["messages"][-1]["role"], "tool")
                self.assertIn("晴天 22 度", body["messages"][-1]["content"])
                sse = (
                    'data: {"choices":[{"delta":{"content":"已核实：今日晴天 22 度。"}}]}\n\n'
                    'data: [DONE]\n\n'
                )
            return httpx.Response(200, content=sse.encode(), headers={"content-type": "text/event-stream"})

        events = []
        logs = []
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with (
                mock.patch.object(settings, "DIRECT_LLM_BASE", "http://127.0.0.1:8805/v1"),
                mock.patch.object(settings, "TAVILY_KEY", "test-tavily-key"),
                mock.patch.object(tools, "web_search", mock.AsyncMock(return_value="晴天 22 度")),
                mock.patch.object(native_engine, "append_run_log", side_effect=logs.append),
            ):
                await native_engine.run_native_loop(
                    client,
                    {
                        "intent": "normal",
                        "lang": "zh",
                        "messages": [{"role": "user", "content": "查一下今天天气"}],
                        "metadata": {"requestId": "req-tool-1"},
                    },
                    lambda ev: self._collect(events, ev),
                )

        self.assertEqual(call_count, 2)
        text = "".join(e["text"] for e in events if e["type"] == "text")
        self.assertEqual(text, "已核实：今日晴天 22 度。")
        self.assertEqual(logs[-1]["tool_calls"], 1)
        self.assertEqual(logs[-1]["worker"], "native-omlx")

    async def test_health_checks_omlx_directly_in_native_mode(self):
        def handler(request: httpx.Request) -> httpx.Response:
            self.assertEqual(str(request.url), "http://127.0.0.1:8805/v1/models")
            return httpx.Response(200, json={"data": [{"id": "qwen4-35b-a3b"}]})

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with (
                mock.patch.object(settings, "ENGINE", "native-omlx"),
                mock.patch.object(settings, "DIRECT_LLM_BASE", "http://127.0.0.1:8805/v1"),
                mock.patch.object(settings, "DIRECT_LLM_MODEL", "qwen4-35b-a3b"),
                mock.patch.object(chassis_app, "MODEL_CLIENT", client),
            ):
                resp = await chassis_app.health()

        self.assertEqual(resp.status_code, 200)
        payload = json.loads(resp.body.decode())
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["engine"], "native-omlx")

    async def _collect(self, events, ev):
        events.append(ev)


if __name__ == "__main__":
    unittest.main()
