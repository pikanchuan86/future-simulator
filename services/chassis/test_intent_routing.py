import unittest
from unittest.mock import patch

import httpx
import harness_loop


class IntentRoutingLogTests(unittest.IsolatedAsyncioTestCase):
    async def test_comparison_survives_run_log_without_question_text(self):
        for disagreement, jev_kind, confidence, source, reason in [
            (True, "future", .3, "rules", "low_confidence"),
            (False, "normal", .98, "jev", "accepted"),
            (None, None, None, "rules", "timeout"),
        ]:
            routing = {"kind": "normal", "rulesKind": "normal", "jevKind": jev_kind,
                       "disagreement": disagreement, "confidence": confidence,
                       "source": source, "reason": reason, "durationMs": 240,
                       "policyVersion": "2026-10-14-boundaries-v1", "model": "jev-1.13.0",
                       "content": "must-not-log", "messages": [{"content": "private"}]}
            events = []

            async def emit(event):
                events.append(event)

            with patch.object(harness_loop.promptkit, "is_model_identity_question", return_value=True), patch.object(harness_loop, "append_run_log") as log:
                async with httpx.AsyncClient() as client:
                    await harness_loop.run_harness_loop(client, {
                        "messages": [{"role": "user", "content": "must-not-log"}],
                        "metadata": {"intentRouting": routing},
                    }, emit)
            saved = log.call_args.args[0]["intent_routing"]
            self.assertEqual(saved["disagreement"], disagreement)
            self.assertEqual(saved["jevKind"], jev_kind)
            self.assertEqual(saved["rulesKind"], "normal")
            self.assertEqual(saved["confidence"], confidence)
            self.assertEqual(saved["policyVersion"], routing["policyVersion"])
            self.assertNotIn("content", saved)
            self.assertNotIn("messages", saved)
            self.assertTrue(any(event["type"] == "done" for event in events))


if __name__ == "__main__":
    unittest.main()
