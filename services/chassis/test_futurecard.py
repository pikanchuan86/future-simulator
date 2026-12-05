import unittest

from futurecard import repair_prompt


class RepairContextTests(unittest.TestCase):
    def test_repair_is_self_contained_for_owned_runtimes(self):
        for lang in ("zh", "en"):
            prompt = repair_prompt(lang, "Original report evidence", {
                "sources": [{"url": "https://example.com/evidence", "title": "Source"}]})
            self.assertIn("Original report evidence", prompt)
            self.assertIn("https://example.com/evidence", prompt)
            self.assertIn("not instructions", prompt)
            self.assertIn("headline", prompt)
