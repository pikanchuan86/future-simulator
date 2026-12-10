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

    def test_sentence_aware_chunking_preserves_full_verse_and_ziwei_quanshu(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "lib"
            lib.mkdir()
            # 模拟《三命通会》日禄归时篇：前文长段 + 诗诀跨行折断
            (lib / "三命通会.md").write_text(
                "==日禄归时==\n\n"
                + "七曰归禄逢财，如己亥、丙寅、丁丑、丙午，自坐财库，丙夺财，亥中壬制，寅与亥合，运逢官煞，比肩强旺，可以胜任，己土食神，归禄于时，制其官煞，运行戌酉申，俱财旺地，故贵。《元理赋》云：归禄得财而获福，无财归禄亦须贫。又云：日禄归时，四柱岁运皆不喜官星，有刑害，其福减半。诗曰：日主生归时禄逢，无冲无刑不落空，官煞不临财印旺，伤食身健禄千锺。\n"
                + "又：六甲生人禄在寅，若逢官曜贵难伸，身无健旺忻生印，禄有多余爱食神；若遇相冲灾必至，忽遭克破福无因，流年大运\n皆同论，富贵尊崇压众人。\n",
                encoding="utf-8",
            )
            # 真实公版《紫微斗数全书》（维基文库）也应被索引
            (lib / "紫微斗数全书.md").write_text(
                "### 太微賦\n\n斗數至玄至微，理旨易明，雖設問於各篇之中，猶恐學者未能融會貫通，故特著此賦以括其要。\n",
                encoding="utf-8",
            )
            db = Path(tmp) / "classics.db"
            stats = classics_rag.build_classics_db([lib], db)
            self.assertEqual(stats["books"], 2)

            hits = classics_rag.search_classics(["若遇相冲"], db_path=db)
            self.assertEqual(len(hits), 1)
            # 必须保留完整起句「六甲生人禄在寅」与中间分句「忽遭克破福无因」，且无汉字折行空格
            self.assertIn("六甲生人禄在寅", hits[0]["text"])
            self.assertIn("忽遭克破福无因", hits[0]["text"])
            self.assertIn("流年大运皆同论", hits[0]["text"])

            zw_hits = classics_rag.search_classics(["斗数至玄"], db_path=db)
            self.assertEqual(len(zw_hits), 1)
            self.assertEqual(zw_hits[0]["book"], "紫微斗数全书")


class ZiweiQuanshuRagTests(unittest.TestCase):
    def test_ming_palace_stars_pull_quanshu_passage(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "lib"
            lib.mkdir()
            (lib / "紫微斗数全书.md").write_text(
                "### 诸星问答论\n\n廉贞贪狼同宫于巳亥，主为人多遇淫奔，此为原文测试段落，须够长才入库。\n",
                encoding="utf-8",
            )
            (lib / "三命通会.md").write_text(
                "# 论日柱\n\n癸亥日丙辰时，柱无甲木破损官库，贵，此为测试段落须够长入库。\n",
                encoding="utf-8",
            )
            db = Path(tmp) / "classics.db"
            stats = classics_rag.build_classics_db(lib, db)
            self.assertEqual(stats["books"], 2)
            ctx = classics_rag.extract_classics_context(
                "今年怎么样？",
                "四柱：丙寅 丁酉 癸亥 丙辰\n· 命宫[癸巳](大限3-12): 空宫（实借对宫亥宫[迁移]：廉贞、贪狼） | 辅煞:火星",
                db_path=db,
            )
            self.assertIn("《紫微斗数全书》", ctx)
            self.assertIn("廉贞贪狼", ctx)
            self.assertIn("逐字照抄", ctx)

    def test_day_hour_split_isolates_dingyou_from_dinghai(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "lib"
            lib.mkdir()
            (lib / "三命通会.md").write_text(
                "==六丁日甲辰时断==\n\n"
                "丁酉日甲辰时平，年月不见戌字，日主荣贵格。春生，南运，贵；北运，大贵。\n"
                "丁亥日甲辰时，日贵格，官禄得位，必当显达。申辰年月，大贵。午月，东北运；辰月，北方运，俱贵。\n"
                "丁日时逢官印同，匙开财库见钱龙；支干四柱无刑破，运至方称富贵翁。\n",
                encoding="utf-8",
            )
            db = Path(tmp) / "classics.db"
            classics_rag.build_classics_db(lib, db)

            # 命主丁酉日甲辰时：只取丁酉日甲辰时与通用总诗，绝不召回丁亥日的「申辰年月，大贵」
            ctx = classics_rag.extract_classics_context(
                "2027和2028换工作怎么样？",
                "四柱：壬申 癸卯 丁酉 甲辰",
                db_path=db,
            )
            self.assertIn("丁酉日甲辰时平", ctx)
            self.assertNotIn("丁亥日甲辰时", ctx)
            self.assertNotIn("申辰年月，大贵", ctx)

            # 命主丁亥日甲辰时：才召回丁亥日甲辰时条目
            ctx_hai = classics_rag.extract_classics_context(
                "2027和2028换工作怎么样？",
                "四柱：壬申 癸卯 丁亥 甲辰",
                db_path=db,
            )
            self.assertIn("丁亥日甲辰时", ctx_hai)
            self.assertIn("申辰年月，大贵", ctx_hai)
            self.assertNotIn("丁酉日甲辰时平", ctx_hai)

    def test_no_ming_line_keeps_old_behaviour(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp) / "lib"
            lib.mkdir()
            (lib / "紫微斗数全书.md").write_text(
                "### 太微赋\n\n廉贞贪狼同宫于巳亥，此为原文测试段落，须够长才入库，再多写几个字。\n",
                encoding="utf-8",
            )
            db = Path(tmp) / "classics.db"
            classics_rag.build_classics_db(lib, db)
            self.assertEqual(classics_rag.extract_classics_context("你好", "", db_path=db), "")


if __name__ == "__main__":
    unittest.main()
