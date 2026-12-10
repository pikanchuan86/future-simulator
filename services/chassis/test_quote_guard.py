import unittest

import quote_guard

SAMPLE_SYS = """【身份设定】你是一位命理大师（例如：《子平真诠》讲『印绶遇财，运喜劫地，官印亦亨，财乡则忌』）。

【紫微要义参考（现代白话精编，非古籍原文：只可化用其意，严禁加书名号或说「古书讲」当原句引用）】
- 精编参考·四化星论（因命宫化禄）：化禄主财、主缘、主能力变现；化权主权、主决断。

【子平八字双盘合参（与紫微交叉印证）】
四柱：壬申 癸卯 丁酉 甲辰｜日主：丁火（生于卯月，月令本气偏印）
《滴天髓》丁火纲要：丁火柔中，内性昭融。抱乙而孝，合壬而忠。旺而不烈，衰而不穷，如有嫡母，可秋可冬。
《穷通宝鉴》丁生卯月调候：二月丁火，湿乙伤丁，先庚后甲，非庚不能去乙，非甲不能引丁。

【本机古籍原典参证（维基文库等公版真实原文片段）】
- 《三命通会》·日禄归时：又：六甲生人禄在寅，若逢官曜贵难伸，身无健旺忻生印，禄有多余爱食神；若遇相冲灾必至，忽遭克破福无因，流年大运皆同论，富贵尊崇压众人。
- 《三命通会-原Agent全本》：丁酉日甲辰时平，年月不见戌字，日主荣贵格。只争运迟见钱龙，先暗后明之命。
- 《紫微斗数全书》·问天府所主若何？：歌曰天府为禄库，入命终是富，万顷置田庄，家资无论数，女命坐香闺，男人食天禄，此是福吉星，四外无不足。
"""


class QuoteGuardTests(unittest.TestCase):
    def test_allows_verbatim_quotes_across_simplified_traditional_and_punctuation(self):
        text = (
            '《紫微斗数全书》讲"天府为禄库，入命终是富，万顷置田庄，家资无论数，女命坐香闺，男人食天禄，此是福吉星，四外无不足"——本质就是仓库。\n'
            '《三命通会》说丁酉日甲辰时——**"只争运迟见钱龙，先暗后明之命。"**\n'
            '《穷通宝鉴》讲二月丁火「先庚后甲」，而《滴天髓》说「丁火柔中，內性昭融」。'
        )
        updated, verified, fixes = quote_guard.verify_and_fix_quotes(text, SAMPLE_SYS)
        self.assertEqual(updated, text)
        self.assertEqual(fixes, [])
        self.assertEqual(len(verified), 4)

    def test_blocks_spliced_quote_missing_middle_clause(self):
        # 复现经典跳句拼接：「若遇相冲灾必至，流年大运皆同论」中间漏了「忽遭克破福无因」
        text = "换大运头一年，《三命通会》讲「若遇相冲灾必至，流年大运皆同论」，说白了就是气场未定。"
        updated, verified, fixes = quote_guard.verify_and_fix_quotes(text, SAMPLE_SYS)
        self.assertNotIn("《三命通会》", updated)
        self.assertNotIn("「若遇相冲灾必至", updated)
        self.assertIn("按传统命理看法，若遇相冲灾必至，流年大运皆同论", updated)
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["reason"], "not_verbatim_in_sources")
        self.assertEqual(verified, [])

    def test_blocks_modern_compiled_notes_and_fabricated_ancient_quotes(self):
        text = (
            "《骨髓赋》说「化禄主财、主缘、主能力变现」。\n"
            "古书云「府相朝垣千钟食禄」，一生富贵。\n"
            "《子平真诠》讲「印绶遇财，运喜劫地，官印亦亨，财乡则忌」。"
        )
        updated, verified, fixes = quote_guard.verify_and_fix_quotes(text, SAMPLE_SYS)
        # 精编参考、编造古书云、以及未在本轮检索到的提示词示例都不得当真原文放行
        self.assertNotIn("《骨髓赋》", updated)
        self.assertNotIn("古书云", updated)
        self.assertNotIn("《子平真诠》", updated)
        self.assertEqual(len(fixes), 3)
        self.assertEqual(verified, [])

    def test_preserves_everyday_metaphor_quotes_without_false_positive(self):
        text = (
            '你是标准的"库里存粮"格局，成长中容易感觉被"卡住"，'
            '《紫微斗数全书》定你为府相朝垣，说明你天生有「稳重持家」的底子。'
        )
        updated, verified, fixes = quote_guard.verify_and_fix_quotes(text, SAMPLE_SYS)
        self.assertEqual(updated, text)
        self.assertEqual(fixes, [])
        self.assertEqual(verified, [])

    def test_rejects_other_day_pillar_quote_dinghai_for_dingyou_chart(self):
        # 复现真实跨日柱串引：命主为丁酉日甲辰时，即便原段同时含丁酉与丁亥，
        # 引用丁亥日甲辰时专属的「申辰年月，大贵」也必须被硬门禁拦截
        mixed_sys = (
            "【子平八字双盘合参】\n"
            "四柱：壬申 癸卯 丁酉 甲辰｜日主：丁火\n\n"
            "【本机古籍原典参证】\n"
            "- 《三命通会》·六丁日甲辰时断·丁酉日甲辰时：丁酉日甲辰时平，年月不见戌字，日主荣贵格。\n"
            "- 《三命通会-原Agent全本》：丁酉日甲辰时平，年月不见戌字，日主荣贵格。"
            "丁亥日甲辰时，日贵格，官禄得位，必当显达。申辰年月，大贵。"
            "丁日时逢官印同，匙开财库见钱龙；只争运迟见钱龙，先暗后明之命。\n"
        )
        # 引用丁亥日的「申辰年月，大贵」-> 必须拦截
        bad = '八字年柱带申辰，古籍讲"申辰年月，大贵"，今年大发。'
        updated, verified, fixes = quote_guard.verify_and_fix_quotes(bad, mixed_sys)
        self.assertNotIn('古籍讲"申辰年月，大贵"', updated)
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0]["reason"], "wrong_day_pillar")
        self.assertEqual(verified, [])

        # 引用丁酉日自己的「年月不见戌字，日主荣贵格」与六日共用总诗「只争运迟见钱龙，先暗后明之命」-> 必须放行
        good = (
            '《三命通会》讲「年月不见戌字，日主荣贵格」，'
            '后文总诗又说「只争运迟见钱龙，先暗后明之命」。'
        )
        kept, ok_verified, ok_fixes = quote_guard.verify_and_fix_quotes(good, mixed_sys)
        self.assertEqual(kept, good)
        self.assertEqual(ok_fixes, [])
        self.assertEqual(len(ok_verified), 2)


if __name__ == "__main__":
    unittest.main()
