import tempfile
import unittest
from pathlib import Path

import classics_rag
import native_engine


class ClassicsRagTests(unittest.TestCase):
    def test_parse_followup_list_preserves_years_and_cleans_bullets(self):
        parsed = native_engine._parse_followup_list(
            '["2027年再换工作会比今年更稳吗？", "1. 合伙人分歧怎么谈退出机制？", "对方命盘里看重哪块？"]'
        )
        self.assertEqual(
            parsed,
            [
                "2027年再换工作会比今年更稳吗？",
                "合伙人分歧怎么谈退出机制？",
                "对方命盘里看重哪块？",
            ],
        )

    def test_build_and_search_handles_simplified_and_traditional(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "lib"
            lib.mkdir()
            (lib / "滴天髓.md").write_text(
                "# 論天干\n\n丁火柔中，內性昭融。抱乙而孝，合壬而忠。旺而不烈，衰而不窮。\n",
                encoding="utf-8",
            )
            (lib / "三命通会.md").write_text(
                "# 論日柱\n\n丁酉日生，貴人坐下長生，聰明俊秀，財官得地，宜靜守不宜妄動。\n",
                encoding="utf-8",
            )
            # 私人文件不应被编入索引
            (lib / "profile.md").write_text("私人命盘档案绝不可入库", encoding="utf-8")

            db = Path(tmp) / "classics.db"
            stats = classics_rag.build_classics_db(lib, db)
            self.assertEqual(stats["books"], 2)
            self.assertGreaterEqual(stats["passages"], 2)

            # 简体搜繁体原文
            hits = classics_rag.search_classics(["丁酉日"], db_path=db)
            self.assertEqual(len(hits), 1)
            self.assertEqual(hits[0]["book"], "三命通会")
            self.assertIn("丁酉日生", hits[0]["text"])

            # 自动结合四柱抽取古籍参证
            ctx = classics_rag.extract_classics_context(
                "今年事业怎么看？",
                "四柱：壬申 癸卯 丁酉 甲辰",
                db_path=db,
            )
            self.assertIn("三命通会", ctx)
            self.assertIn("丁酉日", ctx)

            # 确认私人文件零泄漏
            private_hits = classics_rag.search_classics(["私人命盘"], db_path=db)
            self.assertEqual(private_hits, [])

    def test_missing_db_gracefully_returns_empty(self):
        self.assertEqual(classics_rag.search_classics(["正官"], db_path="/nonexistent/db.sqlite"), [])
        self.assertEqual(
            classics_rag.extract_classics_context("看看正官", "", db_path="/nonexistent/db.sqlite"),
            "",
        )


if __name__ == "__main__":
    unittest.main()
