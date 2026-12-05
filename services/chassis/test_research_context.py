import unittest
from unittest.mock import AsyncMock, patch
import research


class ResearchContextTests(unittest.IsolatedAsyncioTestCase):
    async def test_resolved_anchor_reaches_search(self):
        messages = [{"role": "user", "content": q} for q in ["中考会取消吗？", "那上海呢？", "那北京呢？"]]
        with patch.object(research, "web_search_results", AsyncMock(return_value=[])) as search:
            await research.collect_research(messages, "中考会取消吗？\n那北京呢？")
        self.assertEqual(search.call_args.args[0], "中考会取消吗？ 那北京呢？")

    async def test_explicit_new_topic_does_not_inherit_previous_topic(self):
        messages = [{"role": "user", "content": q} for q in ["中考会取消吗？", "未来AI会如何发展？"]]
        with patch.object(research, "web_search_results", AsyncMock(return_value=[])) as search:
            await research.collect_research(messages, "未来AI会如何发展？")
        self.assertEqual(search.call_args.args[0], "未来AI会如何发展？")

    async def test_full_anchor_is_checked_before_slicing(self):
        messages = [{"role": "user", "content": "那北京呢？"}]
        with patch.object(research, "web_search_results", AsyncMock()) as search:
            result = await research.collect_research(messages, "X" * 500 + " token: fixture-secret\n那北京呢？")
        search.assert_not_called()
        self.assertEqual(result["status"], "failed")
