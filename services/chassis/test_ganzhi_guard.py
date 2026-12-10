import unittest

import ganzhi_guard

SAMPLE_SYS = """【已起好确定性原盘】
八字十年大运（逆排，约5虚岁起运）：壬寅(1998-2007/5-14岁,正官) → 辛丑(2008-2017/15-24岁,偏财) → 庚子(2018-2027/25-34岁,正财) → 己亥(2028-2037/35-44岁,食神)

【当前真实时间与流年锚点】
今天是 2026-12-10，今年是 2026 年（丙午年），命主虚岁 35 岁。
[今年当前 · 2026 丙午年 · 虚岁35]
  大限：己未(未宫叠财帛)
  流年：命宫午宫
  该月流月：庚子(叠父母)

[2027年 · 2027 丁未年 · 虚岁36]
  大限：己未(未宫叠财帛)
  流年：命宫未宫
"""


class GanzhiGuardTests(unittest.TestCase):
    def test_year_ganzhi_exact_calendar(self):
        self.assertEqual(ganzhi_guard.year_ganzhi(2024), "甲辰")
        self.assertEqual(ganzhi_guard.year_ganzhi(2026), "丙午")
        self.assertEqual(ganzhi_guard.year_ganzhi(2027), "丁未")
        self.assertEqual(ganzhi_guard.year_ganzhi(2028), "戊申")
        self.assertEqual(ganzhi_guard.year_ganzhi(1992), "壬申")

    def test_fixes_2027_gengzi_year_regression_case(self):
        # 复现真实线上笔误：小标题写对 2027丁未年，正文误把大运庚子写成了「2027是庚子年」
        raw = "先看2027丁未年。八字方面，2027是庚子年，仍在庚子运最后一年，七杀当道。"
        fixed, fixes = ganzhi_guard.verify_and_fix_ganzhi(raw, SAMPLE_SYS)
        self.assertEqual(fixed, "先看2027丁未年。八字方面，2027是丁未年，仍在庚子运最后一年，七杀当道。")
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["kind"], "year_ganzhi")
        self.assertEqual(fixes[0]["stated"], "庚子")
        self.assertEqual(fixes[0]["expected"], "丁未")

    def test_fixes_relative_year_and_parenthesized_year_ganzhi(self):
        raw = "今年是甲辰年，明年（庚子年）阻力大，后年2028丙午年则转顺。"
        fixed, fixes = ganzhi_guard.verify_and_fix_ganzhi(raw, SAMPLE_SYS)
        self.assertEqual(fixed, "今年是丙午年，明年（丁未年）阻力大，后年2028戊申年则转顺。")
        self.assertEqual(len(fixes), 3)

    def test_fixes_wrong_dayun_but_preserves_valid_transition_sentences(self):
        wrong = "2028年仍在庚子大运，压力未减。"
        fixed, fixes = ganzhi_guard.verify_and_fix_ganzhi(wrong, SAMPLE_SYS)
        self.assertEqual(fixed, "2028年仍在己亥大运，压力未减。")
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["kind"], "year_dayun")

        # 合法的跨运过渡句不应误改
        valid_transition = "2028年恰好是从庚子运过渡到己亥运的拐点。"
        kept, no_fixes = ganzhi_guard.verify_and_fix_ganzhi(valid_transition, SAMPLE_SYS)
        self.assertEqual(kept, valid_transition)
        self.assertEqual(no_fixes, [])

    def test_preserves_pre_lichun_birth_year_and_accurate_text(self):
        birth_pre_lichun = "你是1992年立春前辛未年出生，今年2026丙午年正走在庚子运上。"
        kept, fixes = ganzhi_guard.verify_and_fix_ganzhi(birth_pre_lichun, SAMPLE_SYS)
        self.assertEqual(kept, birth_pre_lichun)
        self.assertEqual(fixes, [])


if __name__ == "__main__":
    unittest.main()
