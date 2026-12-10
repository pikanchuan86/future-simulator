import unittest

import wuxing_guard

DING_SYS = """【子平八字双盘合参】
四柱：壬申 癸卯 丁酉 甲辰｜日主：丁火（生于卯月，月令本气偏印）
"""


class WuxingGuardTests(unittest.TestCase):
    def test_fixes_reversed_controlling_on_day_master_regression(self):
        # 复现上轮真实线上笔误：丁火日主「正财克丁火日主」->「丁火日主克正财」
        raw = "八字层面，庚子运正财克丁火日主本就耗身，最后一年再仓促跳动，根基不稳。"
        fixed, fixes, uncertain = wuxing_guard.verify_and_fix_wuxing(raw, DING_SYS)
        self.assertEqual(
            fixed,
            "八字层面，庚子运丁火日主克正财本就耗身，最后一年再仓促跳动，根基不稳。",
        )
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["reason"], "reversed_ke")
        self.assertEqual(uncertain, [])

    def test_fixes_invalid_and_reversed_generating_exhausting_relations(self):
        # 金生火 -> 火克金；土生火 -> 火生土；火泄土 -> 土泄火；正财克身 -> 正财耗身
        raw = "按五行看，金生火、土生火、火泄土都不对，而且正财克身会让你更累。"
        fixed, fixes, _ = wuxing_guard.verify_and_fix_wuxing(raw, DING_SYS)
        self.assertIn("火克金", fixed)
        self.assertIn("火生土", fixed)
        self.assertIn("土泄火", fixed)
        self.assertIn("正财耗身", fixed)
        self.assertEqual(len(fixes), 4)

    def test_preserves_valid_relations_quotes_counter_idioms_and_negations(self):
        raw = (
            "丁火生土，己土泄丁火，子水克丁火，正财耗丁火日主，食神生正财，正印生日主。\n"
            "古书说「金生火亦奇」，引号内绝不改动。\n"
            "局中金多火熄、财多身弱，属于反侮之象，金克火在这里是反克说法，保留不改。\n"
            "注意并非金生火，也不是木克水。\n"
            "对方是庚金日主，所以对方盘里正财克日主按对方逻辑另论。"
        )
        kept, fixes, _ = wuxing_guard.verify_and_fix_wuxing(raw, DING_SYS)
        self.assertEqual(kept, raw)
        self.assertEqual(fixes, [])

    def test_logs_uncertain_composite_pillars_and_same_element_without_overwriting(self):
        # 庚子含金+水双五行、火生火属同五行，放行并记入 uncertain 供 run_log 观察
        raw = "这一年庚子克丁火，局里又有火生火的比和之象。"
        kept, fixes, uncertain = wuxing_guard.verify_and_fix_wuxing(raw, DING_SYS)
        self.assertEqual(kept, raw)
        self.assertEqual(fixes, [])
        kinds = {u["kind"] for u in uncertain}
        self.assertIn("composite_pillar_relation", kinds)
        self.assertIn("same_element_uncertain", kinds)


if __name__ == "__main__":
    unittest.main()
