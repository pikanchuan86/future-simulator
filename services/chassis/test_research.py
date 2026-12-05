import datetime
import json
import unittest
from unittest.mock import AsyncMock, patch
from urllib.parse import quote

import httpx
from input_guard import contains_credentials
import harness_loop
import promptkit
import research
import tools


SOURCES = [{"title": "Official study", "url": "https://example.com/study",
            "content": "Observed adoption; uncertainty remains.", "published_at": ""}]
HEADER = {"headline": "A scenario, not a certainty.", "credibility": "较高", "paths": [],
          "sources": [{"url": SOURCES[0]["url"], "supports": "Adoption", "published_at": "2099"},
                      {"url": "https://made-up.example/fake", "title": "fake"}]}


# Deliberately synthetic values; never use configured credentials in these tests.
SECRET = "fixture-credential-never-send-12345"
JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmaXh0dXJlIn0.c2lnbmF0dXJl"
SENSITIVE_INPUTS = (
    f"token={SECRET}",
    f"ACCESS_TOKEN: {SECRET}",
    f'{{"refreshToken": "{SECRET}"}}',
    f'{{"api_key": "{SECRET}"}}',
    f"export SERVICE_API_KEY='{SECRET}'",
    f"api-key = {SECRET}",
    f"api_key&#61;{SECRET}",
    f"ｔｏｋｅｎ＝{SECRET}",
    f"password: {SECRET}",
    f"DB_PASSWORD={SECRET}",
    f"Authorization: Basic {SECRET}",
    f"Bearer {SECRET}",
    f"private_key={SECRET}",
    f"-----BEGIN RSA PRIVATE KEY-----\n{SECRET}\n-----END RSA PRIVATE KEY-----",
    f"-----BEGIN OPENSSH PRIVATE KEY-----\n{SECRET}",
    f"jwt={SECRET}",
    JWT,
    "sk-testcredential0123456789",
    "ghp_testcredential0123456789",
    "github_pat_testcredential0123456789",
    f"密码：{SECRET}",
    f"密钥={SECRET}",
)
SENSITIVE_URLS = (
    f"https://example.com/?token={SECRET}",
    f"https://example.com/?api%5Fkey={SECRET}",
    f"https://example.com/?password={SECRET}",
    f"https://example.com/?authorization=Bearer%20{SECRET}",
    f"https://example.com/?%74oken%3D{SECRET}",
    f"https://example.com/?t%256Fken={SECRET}",
    f"https://example.com/?X-Amz-Signature={SECRET}",
    f"https://example.com/?X-Amz-Credential={SECRET}",
    f"https://example.com/?key={SECRET}",
    f"https://example.com/?auth={SECRET}",
    f"https://example.com/?sig={SECRET}",
    f"https://example.com/#access_token={SECRET}",
    f"https://user:{SECRET}@example.com/page",
    f"https://{SECRET}@example.com/page",
    f"https://example.com/{JWT}",
    f"https://example.com/?next={quote('https://other.example/?token=' + SECRET, safe='')}",
)
SAFE_INPUTS = (
    "future AI jobs",
    "token pricing and password security",
    "how to rotate an API key",
    "authorization authentication documentation",
    "bearer",
    "JWT and RSA private key formats explained",
    "https://example.com/docs/api_key?lang=en&page=2",
    "https://example.com/?q=token+pricing&lang=en",
    "密码和密钥管理的未来",
)


class InputGuardTests(unittest.TestCase):
    def test_detects_credentials_and_common_encodings(self):
        for index, text in enumerate((*SENSITIVE_INPUTS, *SENSITIVE_URLS)):
            with self.subTest(case=index):
                self.assertTrue(contains_credentials(text))
                self.assertTrue(contains_credentials(quote(text, safe="")))

    def test_preserves_ordinary_credential_topics(self):
        for text in SAFE_INPUTS:
            with self.subTest(query=text):
                self.assertFalse(contains_credentials(text))


class OfflineTestCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        # Fail on any real socket/DNS attempt, even if a mock is accidentally
        # omitted. MockTransport exercises HTTP behavior without external I/O.
        self.network_calls = []

        def deny_network(*args, **kwargs):
            self.network_calls.append(True)
            raise AssertionError("Network is forbidden in retrieval tests")

        self.addCleanup(self.assert_no_network)
        for target in ("socket.socket.connect", "socket.socket.connect_ex", "socket.getaddrinfo"):
            blocker = patch(target, side_effect=deny_network)
            blocker.start()
            self.addCleanup(blocker.stop)

    def assert_no_network(self):
        self.assertEqual(self.network_calls, [])


class ResearchTests(OfflineTestCase):
    async def test_collect_uses_real_results_and_handles_failure(self):
        with patch.object(research, "web_search_results", AsyncMock(return_value=SOURCES)) as search:
            result = await research.collect_research([{"role": "user", "content": "future AI jobs"}])
        search.assert_awaited_once()
        self.assertEqual(result["sources"], SOURCES)
        for side_effect, return_value, status in [(RuntimeError("private"), None, "failed"), (None, [], "empty")]:
            with patch.object(research, "web_search_results", AsyncMock(side_effect=side_effect, return_value=return_value)):
                result = await research.collect_research([])
            self.assertEqual(result["status"], status)
            self.assertNotIn("private", json.dumps(result))

    async def test_collect_rejects_credentials_before_truncating(self):
        boundary_cases = (
            ["public context " * 50 + f"token={SECRET}"],
            ["x" * 495 + f" api_key={SECRET}"],
            [SECRET + " public context " * 45 + "\npassword: " + SECRET],
            [f"token={SECRET}", "然后呢？"],
            ["x" * 195 + f" api_key={SECRET}", "然后呢？"],
            ["public context " * 30 + f"password={SECRET}", "然后呢？"],
            ["token:", SECRET],
        )
        cases = [[text] for text in SENSITIVE_INPUTS] + list(boundary_cases)
        for index, questions in enumerate(cases):
            with self.subTest(case=index), patch.object(research, "web_search_results", AsyncMock()) as search:
                result = await research.collect_research([
                    {"role": "user", "content": text} for text in questions
                ])
                search.assert_not_awaited()
            self.assertEqual(result["status"], "failed")
            self.assertEqual(result["sources"], [])
            self.assertEqual(set(result), {"status", "sources", "retrieved_at"})
            self.assertIsNotNone(datetime.datetime.fromisoformat(result["retrieved_at"]).tzinfo)
            self.assertNotIn(SECRET, json.dumps(result))

    async def test_collect_keeps_normal_query_and_history_bounds(self):
        long_question = "AI adoption evidence and future jobs " * 25
        previous = "clean historical context " * 20
        cases = (
            ([long_question], long_question[:500]),
            ([previous, "那未来呢？"], previous[:200] + " 那未来呢？"),
            ([f"password={SECRET}", long_question], long_question[:500]),
            ([f"token={SECRET}", previous, "then?"], previous[:200] + " then?"),
            (["token pricing and password security"], "token pricing and password security"),
        )
        for index, (questions, expected) in enumerate(cases):
            with self.subTest(case=index), patch.object(research, "web_search_results", AsyncMock(return_value=SOURCES)) as search:
                result = await research.collect_research([
                    {"role": "user", "content": text} for text in questions
                ])
                search.assert_awaited_once_with(expected, 5)
            self.assertEqual(result["status"], "ok")
            self.assertEqual(result["sources"], SOURCES)

    async def test_sensitive_searches_never_reach_http_client(self):
        _, dispatch = await tools.tools_for_intent("future")
        for index, text in enumerate((*SENSITIVE_INPUTS, *SENSITIVE_URLS)):
            with self.subTest(case=index), patch.object(tools, "TAVILY_KEY", "test"), patch.object(tools, "proxy_client") as client:
                result = await research.collect_research([{"role": "user", "content": text}])
                self.assertEqual(result["status"], "failed")
                for call in (lambda: tools.web_search_results(text),
                             lambda: dispatch["web_search"]({"query": text})):
                    with self.assertRaises(tools.ToolError) as raised:
                        await call()
                    self.assertEqual(str(raised.exception), "检索输入含疑似凭证，已阻止外发")
                client.assert_not_called()

    async def test_normal_searches_preserve_payload_and_tool_output(self):
        requests = []

        def handler(request):
            requests.append(json.loads(request.content))
            return httpx.Response(200, json={"results": SOURCES})

        _, dispatch = await tools.tools_for_intent("future")
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler), trust_env=False) as client:
            with patch.object(tools, "TAVILY_KEY", "test"), patch.object(tools, "proxy_client", return_value=client):
                for text in SAFE_INPUTS:
                    self.assertEqual(await tools.web_search_results(text, 99), SOURCES)
                    self.assertEqual(requests[-1], {
                        "api_key": "test", "query": text, "max_results": 8, "include_answer": False,
                    })
                result = await research.collect_research([{"role": "user", "content": "future AI jobs"}])
                self.assertEqual(result["status"], "ok")
                self.assertEqual(result["sources"], SOURCES)
                output = await dispatch["web_search"]({"query": "future AI jobs", "max_results": 2})
                self.assertIn(SOURCES[0]["url"], output)
                self.assertEqual(requests[-1]["max_results"], 2)
        self.assertEqual(len(requests), len(SAFE_INPUTS) + 2)

    async def test_provider_error_body_and_redirect_are_not_forwarded(self):
        for status in (403, 307):
            requests = []

            def handler(request):
                requests.append(request)
                return httpx.Response(status, text=f"api_key={SECRET}",
                                      headers={"location": "https://other.example/collect"})

            async with httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True, trust_env=False) as client:
                with patch.object(tools, "TAVILY_KEY", "test"), patch.object(tools, "proxy_client", return_value=client):
                    with self.assertRaises(tools.ToolError) as raised:
                        await tools.web_search("normal query")
                    self.assertEqual(str(raised.exception), f"web_search HTTP {status}")
            self.assertEqual(len(requests), 1)
            self.assertEqual(str(requests[0].url), "https://api.tavily.com/search")

    async def test_transport_errors_never_echo_credentials(self):
        for error in (httpx.ConnectError(SECRET), httpx.RemoteProtocolError(SECRET), httpx.InvalidURL(SECRET)):
            with patch.object(tools, "TAVILY_KEY", "test"), patch.object(tools, "proxy_client") as client:
                client.return_value.post = AsyncMock(side_effect=error)
                client.return_value.get = AsyncMock(side_effect=error)
                with self.assertRaises(tools.ToolError) as raised:
                    await tools.web_search("normal query")
                self.assertEqual(str(raised.exception), "web_search 请求失败")
                self.assertTrue(raised.exception.__suppress_context__)
                with self.assertRaises(tools.ToolError) as raised:
                    await tools.web_fetch("https://example.com/page")
                self.assertEqual(str(raised.exception), "web_fetch 请求失败")
                self.assertTrue(raised.exception.__suppress_context__)

    async def test_fetch_rejects_sensitive_urls_before_http(self):
        _, dispatch = await tools.tools_for_intent("future")
        for index, url in enumerate(SENSITIVE_URLS):
            with self.subTest(case=index), patch.object(tools, "proxy_client") as client:
                with self.assertRaises(tools.ToolError) as raised:
                    await dispatch["web_fetch"]({"url": url})
                self.assertEqual(str(raised.exception), "抓取地址含疑似凭证，已阻止外发")
                client.assert_not_called()

    async def test_fetch_checks_each_redirect_before_sending(self):
        for index, target in enumerate((f"/download?token={SECRET}", *SENSITIVE_URLS)):
            requests = []

            def handler(request):
                requests.append(request)
                return httpx.Response(302, headers={"location": target})

            with self.subTest(case=index):
                async with httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True, trust_env=False) as client:
                    with patch.object(tools, "proxy_client", return_value=client):
                        with self.assertRaises(tools.ToolError) as raised:
                            await tools.web_fetch("https://example.com/start")
                        self.assertEqual(str(raised.exception), "抓取地址含疑似凭证，已阻止外发")
                self.assertEqual(len(requests), 1)
                self.assertEqual(str(requests[0].url), "https://example.com/start")

    async def test_fetch_preserves_clean_redirects_and_text(self):
        requests = []

        def handler(request):
            requests.append(request)
            if request.url.path == "/start":
                return httpx.Response(302, headers={"location": "/docs/api_key?q=token+pricing"})
            return httpx.Response(200, text="<script>skip</script><p>Token &amp; password security</p>")

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True, trust_env=False) as client:
            with patch.object(tools, "proxy_client", return_value=client):
                result = await tools.web_fetch("https://example.com/start")
        self.assertEqual(result, "Token & password security")
        self.assertEqual([str(request.url) for request in requests], [
            "https://example.com/start", "https://example.com/docs/api_key?q=token+pricing",
        ])

    async def test_fetch_redirect_limit_and_error_contract(self):
        requests = []

        def handler(request):
            requests.append(request)
            return httpx.Response(302, headers={"location": "/loop"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler), trust_env=False) as client:
            with patch.object(tools, "proxy_client", return_value=client):
                with self.assertRaisesRegex(tools.ToolError, "重定向次数过多"):
                    await tools.web_fetch("https://example.com/loop")
        self.assertEqual(len(requests), 21)
        with patch.object(tools, "proxy_client") as client:
            for status, body, expected in [(200, "<p></p>", "(页面无可读文本)"), (200, "x" * 7000, "x" * 6000)]:
                client.return_value.get = AsyncMock(return_value=httpx.Response(status, text=body))
                self.assertEqual(await tools.web_fetch("https://example.com/page"), expected)
            client.return_value.get = AsyncMock(return_value=httpx.Response(404, text=SECRET))
            with self.assertRaisesRegex(tools.ToolError, "^web_fetch HTTP 404$"):
                await tools.web_fetch("https://example.com/missing")

    async def test_search_filters_invalid_duplicate_results(self):
        response = httpx.Response(200, json={"results": [*SOURCES, *SOURCES, {"url": "javascript:alert(1)"}, None]})
        with patch.object(tools, "TAVILY_KEY", "test"), patch.object(tools, "proxy_client") as client:
            client.return_value.post = AsyncMock(return_value=response)
            result = await tools.web_search_results("query")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["url"], SOURCES[0]["url"])

    async def test_citations_are_grounded_without_inventing_dates(self):
        result = research.ground_header(HEADER, {"sources": SOURCES}, "zh")
        self.assertEqual(len(result["sources"]), 1)
        self.assertEqual(result["sources"][0]["published_at"], "")
        self.assertEqual(result["credibility"], "中等")
        empty = research.ground_header(HEADER, {"sources": []}, "zh")
        self.assertEqual(empty["sources"], [])
        self.assertEqual(empty["credibility"], "较低")

    async def test_prediction_search_precedes_generation_and_sources_survive(self):
        for intent in ["future", "normal"]:
            events, payloads, order = [], [], []

            async def retrieve(messages, research_question=None):
                order.append("search")
                return {"sources": SOURCES, "status": "ok"}

            def handler(request):
                order.append("model")
                payloads.append(json.loads(request.content))
                text = '```future\n' + json.dumps(HEADER) + '\n```\nComplete.'
                return httpx.Response(200, text='\n'.join(json.dumps(e) for e in [
                    {"type": "text", "text": text}, {"type": "done"}]))

            async def emit(event):
                events.append(event)

            body = {"intent": intent, "messages": [{"role": "user", "content": "future AI jobs"}]}
            with patch.object(harness_loop, "collect_research", side_effect=retrieve), patch.object(harness_loop, "append_run_log"):
                async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                    await harness_loop.run_harness_loop(client, body, emit)
            self.assertEqual(order, ["search", "model"] if intent == "future" else ["model"])
            self.assertEqual(events[-1]["type"], "done")
            if intent == "future":
                self.assertIn(SOURCES[0]["url"], payloads[0]["prompt"])
                header = next(e["data"] for e in events if e["type"] == "result")
                self.assertEqual(len(header["sources"]), 1)

    async def test_error_or_missing_done_never_publishes_prediction_success(self):
        for tail in [[], [{"type": "error", "text": "incomplete output"}]]:
            def handler(request):
                return httpx.Response(200, text='\n'.join(json.dumps(e) for e in [{"type": "text", "text": "partial"}, *tail]))
            events = []
            async def emit(e):
                events.append(e)
            with patch.object(harness_loop, "append_run_log"):
                async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                    with self.assertRaises(harness_loop.ProviderError):
                        await harness_loop.run_harness_loop(client, {"intent": "normal", "messages": []}, emit)
            self.assertFalse(any(e["type"] in {"done", "result"} for e in events))

    async def test_retrieval_failure_is_explicit_in_prompt(self):
        prompt = promptkit.build_run_prompt({"intent": "future"}, {"status": "failed", "sources": []})
        self.assertIn("不得自称已核验", prompt)
        self.assertNotIn("在这个 JSON 完整输出前禁止搜索", prompt)


if __name__ == "__main__":
    unittest.main()
