"""确定性干支与十神一致性校验及自动纠偏模块（<1ms，零额外模型调用）。

防线覆盖：
1. 公历年份 ↔ 流年干支（如把「2027丁未年」误写成「2027是庚子年」）；
2. 相对年份（今年/明年/后年/去年）↔ 流年干支；
3. 公历年份 ↔ 八字十年大运归属（放行合法的跨运过渡句）；
4. 相对年份 ↔ 八字大运起运年份（如 2026 年语境下把 2028 才交的己亥运误说成「明年交己亥运」->「2028年交己亥运」）；
5. 天干/地支 + 十神配对（如丁火日主把「甲木正印」误写成「甲木食神」、把「己土食神」误写成「己土正官」）。
"""
from __future__ import annotations

import datetime
import re

_STEMS = "甲乙丙丁戊己庚辛壬癸"
_BRANCHES = "子丑寅卯辰巳午未申酉戌亥"
_GZ = r"[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]"
_TEN_GOD_ALTS = r"正官|偏官|七杀|七煞|正财|偏财|食神|伤官|正印|偏印|枭神|枭印|比肩|劫财"

# 五行与阴阳映射（确定性子平规则）
_STEM_ELEM = {
    "甲": "木", "乙": "木",
    "丙": "火", "丁": "火",
    "戊": "土", "己": "土",
    "庚": "金", "辛": "金",
    "壬": "水", "癸": "水",
}
_STEM_YANG = {
    "甲": True, "乙": False,
    "丙": True, "丁": False,
    "戊": True, "己": False,
    "庚": True, "辛": False,
    "壬": True, "癸": False,
}
_BRANCH_MAIN_STEM = {
    "子": "癸", "丑": "己", "寅": "甲", "卯": "乙",
    "辰": "戊", "巳": "丙", "午": "丁", "未": "己",
    "申": "庚", "酉": "辛", "戌": "戊", "亥": "壬",
}
_BRANCH_ELEM = {
    "子": "水", "丑": "土", "寅": "木", "卯": "木",
    "辰": "土", "巳": "火", "午": "火", "未": "土",
    "申": "金", "酉": "金", "戌": "土", "亥": "水",
}
_PRODUCES = {"木": "火", "火": "土", "土": "金", "金": "水", "水": "木"}
_CONTROLS = {"木": "土", "土": "水", "水": "火", "火": "金", "金": "木"}

# 十神同义词归一（七杀/七煞/偏官等价，偏印/枭神/枭印等价，命中同义词不误改）
_TEN_GOD_CANON = {
    "正官": "正官",
    "偏官": "七杀",
    "七杀": "七杀",
    "七煞": "七杀",
    "正财": "正财",
    "偏财": "偏财",
    "食神": "食神",
    "伤官": "伤官",
    "正印": "正印",
    "偏印": "偏印",
    "枭神": "偏印",
    "枭印": "偏印",
    "比肩": "比肩",
    "劫财": "劫财",
}

# 1) 公历年份 + 干支年，例如「2027是庚子年」「2027年（庚子年）」「2027庚子年」「2027（庚子）年」
_YEAR_GZ_RE = re.compile(
    rf"(?<![\d\-])((?:19|20)\d{{2}})(\s*年?\s*(?:是|为|属|正值|乃|·|（|\()?\s*)({_GZ})(\s*(?:）|\))?\s*年)"
)

# 2) 相对年份 + 干支年，例如「今年是甲辰年」「明年庚子年」「后年丁未年」
_REL_YEAR_GZ_RE = re.compile(
    rf"(今年|明年|后年|去年)(\s*(?:是|为|正值|·|（|\()?\s*)({_GZ})(\s*(?:）|\))?\s*年)"
)
_REL_OFFSETS = {"去年": -1, "今年": 0, "明年": 1, "后年": 2}

# 3) 公历年份 + 明确归属八字大运，例如「2028年仍在庚子大运」「2027年走己亥运」
_YEAR_DAYUN_RE = re.compile(
    rf"(?<![\d\-])((?:19|20)\d{{2}})(\s*年?\s*(?:正处|处在|还在|仍在|走|行|属于|进入|步入|换入|交入|是)(?:于|在|到|进)?\s*)({_GZ})((?:十年)?大?运)"
)

# 4) 相对年份 + 换运/交运，例如「明年交己亥运」「今年换入己亥大运」
_REL_DAYUN_TRANS_RE = re.compile(
    rf"(去年|今年|明年|后年)(\s*(?:正式)?(?:交入|交|换入|步入|进入|转入|开启|迎来|换到|换进)\s*)({_GZ})((?:十年)?大?运)"
)

# 4.5) 相对年份/公历年份 + 「XX运最后一年/第一年」，以及小节标题下的「今年是这步大运最后一年」
_DAYUN_EDGE_LAST = r"最后一年|尾年|收官年|收尾年|收官之年|末年"
_DAYUN_EDGE_FIRST = r"第一年|头一年|元年|起始年|开局年|开篇年"
_DAYUN_EDGE_ALL = rf"{_DAYUN_EDGE_LAST}|{_DAYUN_EDGE_FIRST}"
_REL_DAYUN_EDGE_RE = re.compile(
    rf"(去年|今年|明年|后年)(\s*(?:是|为|正值|恰好是|刚好是|也是|就是)\s*(?:你|你的|您|您的|这步|该步)?\s*)({_GZ})((?:十年)?大?运(?:的|里的|中的)?)({_DAYUN_EDGE_ALL})"
)
_YEAR_DAYUN_EDGE_RE = re.compile(
    rf"(?<![\d\-])((?:19|20)\d{{2}})(\s*年\s*(?:是|为|正值|恰好是|刚好是|也是|就是)\s*(?:你|你的|您|您的|这步|该步)?\s*)({_GZ})((?:十年)?大?运(?:的|里的|中的)?)({_DAYUN_EDGE_ALL})"
)
_REL_IMPLICIT_DAYUN_EDGE_RE = re.compile(
    rf"(去年|今年|明年|后年)(\s*(?:是|为|正值|恰好是|刚好是|也是|就是)\s*(?:你|你的|您|您的)?\s*(?:这步|当前|此步|本步)?(?:大运|运)(?:的|里的|中的)?)({_DAYUN_EDGE_ALL})"
)
_SECTION_HEADING_YEAR_RE = re.compile(r"^#{1,4}[^\n]*?((?:19|20)\d{2})\s*年", re.MULTILINE)

# 5) 天干 + (可选五行/连词) + 十神，例如「甲木食神」「己土正官」「甲为食神」「丙火是正财」
# 负向后顾/前瞻排除两字干支柱（如「甲辰」后跟十神）以及「大运/流年」名后带括注
_STEM_TENGOD_RE = re.compile(
    rf"(?<![{_STEMS}{_BRANCHES}])([{_STEMS}])([木火土金水])(\s*(?:是|为|属|即|乃|的)?\s*)({_TEN_GOD_ALTS})"
    rf"|(?<![{_STEMS}{_BRANCHES}])([{_STEMS}])(\s*(?:是|为|属|即|乃)\s*)({_TEN_GOD_ALTS})"
)

# 6) 地支 + 五行 + 十神，例如「亥水正财」「子水正印」（强制要求带五行字以零误伤）
_BRANCH_TENGOD_RE = re.compile(
    rf"(?<![{_STEMS}{_BRANCHES}])([{_BRANCHES}])([木火土金水])(\s*(?:是|为|属|即|乃|的)?\s*)({_TEN_GOD_ALTS})"
)

# 引号范围（古籍原句内部绝不改动，尊重原书用词）
_QUOTE_SPAN_RE = re.compile(r"「[^」]{1,200}」|『[^』]{1,200}』|“[^”]{1,200}”|\"[^\"\n]{1,200}\"")

# 从系统提示词解析真值
_SYS_CUR_YEAR_RE = re.compile(r"今年是\s*((?:19|20)\d{2})\s*年")
_SYS_DAY_MASTER_RE = re.compile(rf"日主：([{_STEMS}])")
_SYS_FOUR_PILLARS_RE = re.compile(rf"四柱：({_GZ})\s+({_GZ})\s+({_GZ})\s+({_GZ})")
_SYS_DAYUN_STEP_RE = re.compile(rf"({_GZ})\((\d{{4}})-(\d{{4}})/")
_SYS_HORO_BLOCK_RE = re.compile(
    rf"\[[^\]]*?((?:19|20)\d{{2}})\s+({_GZ})年[^\]]*\]([\s\S]*?)(?=\n\[|\n【|\Z)"
)
_SYS_DECADAL_RE = re.compile(rf"大限：({_GZ})")
_SYS_MONTHLY_RE = re.compile(rf"该月流月：({_GZ})")

_BIRTH_CONTEXT_RE = re.compile(r"出生|生于|本命|年柱|八字|立春前|腊月|正月")
_TRANSITION_RE = re.compile(r"从.*?(?:过渡|切换|换入|交入|交接|转入|到|转向)")
_PARTNER_CONTEXT_RE = re.compile(r"对方|伴侣|另一半|配偶|他命|她命|合盘对象")


def year_ganzhi(year: int) -> str:
    """按干支纪年精确计算公历年份对应的流年干支（如 2026->丙午, 2027->丁未, 2028->戊申）。"""
    return _STEMS[(year - 4) % 10] + _BRANCHES[(year - 4) % 12]


def ten_god(day_master: str, target_stem: str) -> str | None:
    """根据子平日主与目标天干，确定性计算十神名称。"""
    if day_master not in _STEM_ELEM or target_stem not in _STEM_ELEM:
        return None
    me_e, tg_e = _STEM_ELEM[day_master], _STEM_ELEM[target_stem]
    same_pol = _STEM_YANG[day_master] == _STEM_YANG[target_stem]
    if me_e == tg_e:
        return "比肩" if same_pol else "劫财"
    if _PRODUCES[me_e] == tg_e:
        return "食神" if same_pol else "伤官"
    if _CONTROLS[me_e] == tg_e:
        return "偏财" if same_pol else "正财"
    if _CONTROLS[tg_e] == me_e:
        return "七杀" if same_pol else "正官"
    if _PRODUCES[tg_e] == me_e:
        return "偏印" if same_pol else "正印"
    return None


def branch_main_ten_god(day_master: str, branch: str) -> str | None:
    """按地支本气藏干计算该地支对应的本气十神。"""
    stem = _BRANCH_MAIN_STEM.get(branch)
    return ten_god(day_master, stem) if stem else None


def parse_ground_truth(system_context: str, today_year: int | None = None) -> dict:
    """从排盘引擎注入的 system_context 解析确定性年份、日主、大运与大限真值。"""
    ctx = system_context or ""
    cur_m = _SYS_CUR_YEAR_RE.search(ctx)
    cur_year = int(cur_m.group(1)) if cur_m else (today_year or datetime.date.today().year)

    day_master: str | None = None
    dm_m = _SYS_DAY_MASTER_RE.search(ctx)
    if dm_m:
        day_master = dm_m.group(1)
    else:
        fp_m = _SYS_FOUR_PILLARS_RE.search(ctx)
        if fp_m:
            day_master = fp_m.group(3)[0]

    dayun_steps: list[tuple[str, int, int]] = []
    for m in _SYS_DAYUN_STEP_RE.finditer(ctx):
        dayun_steps.append((m.group(1), int(m.group(2)), int(m.group(3))))

    decadal_by_year: dict[int, str] = {}
    monthly_by_year: dict[int, str] = {}
    for m in _SYS_HORO_BLOCK_RE.finditer(ctx):
        y = int(m.group(1))
        block = m.group(3)
        dm = _SYS_DECADAL_RE.search(block)
        if dm:
            decadal_by_year[y] = dm.group(1)
        mm = _SYS_MONTHLY_RE.search(block)
        if mm:
            monthly_by_year[y] = mm.group(1)

    return {
        "current_year": cur_year,
        "day_master": day_master,
        "dayun_steps": dayun_steps,
        "decadal_by_year": decadal_by_year,
        "monthly_by_year": monthly_by_year,
    }


def active_dayun_for_year(dayun_steps: list[tuple[str, int, int]], year: int) -> str | None:
    for gz, start_y, end_y in dayun_steps:
        if start_y <= year <= end_y:
            return gz
    return None


def _inside_spans(pos: int, spans: list[tuple[int, int]]) -> bool:
    return any(s <= pos < e for s, e in spans)


def _nearest_heading_year(text: str, pos: int) -> int | None:
    """查找当前段落上方最近的 Markdown 小节标题中的公历年份（如 ### 2027年（丁未））。"""
    last_year: int | None = None
    for m in _SECTION_HEADING_YEAR_RE.finditer(text, 0, pos):
        last_year = int(m.group(1))
    return last_year


def _is_last_edge(role_word: str) -> bool:
    return bool(re.fullmatch(_DAYUN_EDGE_LAST, role_word))


def _sentence_around(text: str, start: int, end: int) -> str:
    s = max(0, text.rfind("。", 0, start) + 1, text.rfind("\n", 0, start) + 1)
    e = len(text)
    for stop in ("。", "！", "？", "\n"):
        idx = text.find(stop, end)
        if idx != -1 and idx < e:
            e = idx
    return text[s:e]


def verify_and_fix_ganzhi(
    text: str,
    system_context: str = "",
    *,
    today_year: int | None = None,
) -> tuple[str, list[dict[str, object]]]:
    """校验并确定性纠偏回复正文中的干支纪年、相对年份换运、大运归属与十神配对笔误。

    返回 (corrected_text, fixes)；无偏差时原样返回且 fixes=[]。
    """
    if not text:
        return text, []

    truth = parse_ground_truth(system_context, today_year=today_year)
    cur_year: int = truth["current_year"]
    day_master: str | None = truth["day_master"]
    dayun_steps: list[tuple[str, int, int]] = truth["dayun_steps"]
    fixes: list[dict[str, object]] = []

    def _fix_year_gz(m: re.Match[str]) -> str:
        year = int(m.group(1))
        sep = m.group(2)
        stated = m.group(3)
        suffix = m.group(4)
        expected = year_ganzhi(year)
        if stated == expected:
            return m.group(0)
        # 兼容立春前出生的旧历年柱（如 1992 年立春前生人年柱辛未）
        if stated == year_ganzhi(year - 1):
            win = text[max(0, m.start() - 18) : min(len(text), m.end() + 18)]
            if _BIRTH_CONTEXT_RE.search(win):
                return m.group(0)
        fixes.append({"kind": "year_ganzhi", "year": year, "stated": stated, "expected": expected})
        return f"{m.group(1)}{sep}{expected}{suffix}"

    updated = _YEAR_GZ_RE.sub(_fix_year_gz, text)

    def _fix_rel_year_gz(m: re.Match[str]) -> str:
        label = m.group(1)
        sep = m.group(2)
        stated = m.group(3)
        suffix = m.group(4)
        target_year = cur_year + _REL_OFFSETS[label]
        expected = year_ganzhi(target_year)
        if stated == expected:
            return m.group(0)
        fixes.append(
            {
                "kind": "relative_year_ganzhi",
                "label": label,
                "year": target_year,
                "stated": stated,
                "expected": expected,
            }
        )
        return f"{label}{sep}{expected}{suffix}"

    updated = _REL_YEAR_GZ_RE.sub(_fix_rel_year_gz, updated)

    if dayun_steps:
        dayun_bounds = {gz: (start_y, end_y) for gz, start_y, end_y in dayun_steps}
        dayun_start_map = {gz: start_y for gz, start_y, _ in dayun_steps}

        def _fix_year_dayun(m: re.Match[str]) -> str:
            year = int(m.group(1))
            verb = m.group(2)
            stated = m.group(3)
            suffix = m.group(4)
            expected = active_dayun_for_year(dayun_steps, year)
            if not expected or stated == expected:
                return m.group(0)
            clause = _sentence_around(updated, m.start(), m.end())
            if expected in clause and _TRANSITION_RE.search(clause):
                return m.group(0)
            fixes.append({"kind": "year_dayun", "year": year, "stated": stated, "expected": expected})
            return f"{m.group(1)}{verb}{expected}{suffix}"

        updated = _YEAR_DAYUN_RE.sub(_fix_year_dayun, updated)

        # 相对年份换运纠偏（如 2026 年里把 2028 才交的己亥运顺嘴写成「明年交己亥运」->「2028年交己亥运」）
        def _fix_rel_dayun_trans(m: re.Match[str]) -> str:
            label = m.group(1)
            verb = m.group(2)
            stated_gz = m.group(3)
            suffix = m.group(4)
            real_start = dayun_start_map.get(stated_gz)
            if real_start is None:
                return m.group(0)
            stated_year = cur_year + _REL_OFFSETS[label]
            if real_start == stated_year:
                return m.group(0)
            if abs(real_start - stated_year) <= 3:
                fixes.append(
                    {
                        "kind": "relative_dayun_year",
                        "label": label,
                        "stated_year": stated_year,
                        "dayun": stated_gz,
                        "expected_year": real_start,
                    }
                )
                return f"{real_start}年{verb}{stated_gz}{suffix}"
            return m.group(0)

        updated = _REL_DAYUN_TRANS_RE.sub(_fix_rel_dayun_trans, updated)

        # 相对年份 + 「XX大运最后一年/第一年」校验（含小节标题下误写「今年」的场景）
        def _fix_rel_dayun_edge(m: re.Match[str]) -> str:
            label, bridge, stated_gz, dy_word, edge = m.groups()
            bounds = dayun_bounds.get(stated_gz)
            if not bounds:
                return m.group(0)
            expected_year = bounds[1] if _is_last_edge(edge) else bounds[0]
            stated_year = cur_year + _REL_OFFSETS[label]
            if stated_year == expected_year:
                return m.group(0)
            fixes.append(
                {
                    "kind": "relative_dayun_edge",
                    "label": label,
                    "stated_year": stated_year,
                    "dayun": stated_gz,
                    "edge": edge,
                    "expected_year": expected_year,
                }
            )
            return f"{expected_year}年{bridge}{stated_gz}{dy_word}{edge}"

        updated = _REL_DAYUN_EDGE_RE.sub(_fix_rel_dayun_edge, updated)

        # 公历年份 + 「XX大运最后一年/第一年」校验（如「2026年是庚子大运最后一年」->「2027年是庚子大运最后一年」）
        def _fix_year_dayun_edge(m: re.Match[str]) -> str:
            stated_year = int(m.group(1))
            bridge, stated_gz, dy_word, edge = m.group(2), m.group(3), m.group(4), m.group(5)
            bounds = dayun_bounds.get(stated_gz)
            if not bounds:
                return m.group(0)
            expected_year = bounds[1] if _is_last_edge(edge) else bounds[0]
            if stated_year == expected_year or abs(stated_year - expected_year) > 3:
                return m.group(0)
            fixes.append(
                {
                    "kind": "year_dayun_edge",
                    "stated_year": stated_year,
                    "dayun": stated_gz,
                    "edge": edge,
                    "expected_year": expected_year,
                }
            )
            return f"{expected_year}{bridge}{stated_gz}{dy_word}{edge}"

        updated = _YEAR_DAYUN_EDGE_RE.sub(_fix_year_dayun_edge, updated)

        # 小节标题下未写大运干支的「今年是这步大运最后一年/第一年」校验，消除跨年小节里的相对指代歧义
        def _fix_implicit_dayun_edge(m: re.Match[str]) -> str:
            label, bridge, edge = m.groups()
            stated_year = cur_year + _REL_OFFSETS[label]
            heading_year = _nearest_heading_year(updated, m.start())
            ref_year = heading_year if heading_year is not None else stated_year
            active_gz = active_dayun_for_year(dayun_steps, ref_year)
            expected_year: int | None = None
            if active_gz and active_gz in dayun_bounds:
                bounds = dayun_bounds[active_gz]
                expected_year = bounds[1] if _is_last_edge(edge) else bounds[0]
            elif heading_year is not None and heading_year != stated_year:
                expected_year = heading_year
            if expected_year is None or stated_year == expected_year:
                return m.group(0)
            fixes.append(
                {
                    "kind": "implicit_dayun_edge",
                    "label": label,
                    "stated_year": stated_year,
                    "heading_year": heading_year,
                    "edge": edge,
                    "expected_year": expected_year,
                }
            )
            return f"{expected_year}年{bridge}{edge}"

        updated = _REL_IMPLICIT_DAYUN_EDGE_RE.sub(_fix_implicit_dayun_edge, updated)

    # 十神配对确定性校验（按本盘日主核对天干/地支与十神，跳过引号内原典及合盘对方语境）
    if day_master:
        quote_spans = [(qm.start(), qm.end()) for qm in _QUOTE_SPAN_RE.finditer(updated)]

        def _fix_stem_tengod(m: re.Match[str]) -> str:
            if _inside_spans(m.start(), quote_spans):
                return m.group(0)
            if _PARTNER_CONTEXT_RE.search(_sentence_around(updated, m.start(), m.end())):
                return m.group(0)
            if m.group(1):
                stem, elem, sep, stated = m.group(1), m.group(2), m.group(3), m.group(4)
                # 若五行字本身就不匹配该天干（例如胡写的组合），只校验合法五行字
                if _STEM_ELEM.get(stem) != elem:
                    return m.group(0)
                prefix = f"{stem}{elem}{sep}"
            else:
                stem, sep, stated = m.group(5), m.group(6), m.group(7)
                prefix = f"{stem}{sep}"
            expected = ten_god(day_master, stem)
            if not expected:
                return m.group(0)
            if _TEN_GOD_CANON.get(stated) == expected:
                return m.group(0)
            fixes.append(
                {
                    "kind": "stem_ten_god",
                    "day_master": day_master,
                    "stem": stem,
                    "stated": stated,
                    "expected": expected,
                }
            )
            return f"{prefix}{expected}"

        updated = _STEM_TENGOD_RE.sub(_fix_stem_tengod, updated)

        quote_spans = [(qm.start(), qm.end()) for qm in _QUOTE_SPAN_RE.finditer(updated)]

        def _fix_branch_tengod(m: re.Match[str]) -> str:
            if _inside_spans(m.start(), quote_spans):
                return m.group(0)
            if _PARTNER_CONTEXT_RE.search(_sentence_around(updated, m.start(), m.end())):
                return m.group(0)
            branch, elem, sep, stated = m.group(1), m.group(2), m.group(3), m.group(4)
            if _BRANCH_ELEM.get(branch) != elem:
                return m.group(0)
            expected = branch_main_ten_god(day_master, branch)
            if not expected:
                return m.group(0)
            if _TEN_GOD_CANON.get(stated) == expected:
                return m.group(0)
            fixes.append(
                {
                    "kind": "branch_ten_god",
                    "day_master": day_master,
                    "branch": branch,
                    "stated": stated,
                    "expected": expected,
                }
            )
            return f"{branch}{elem}{sep}{expected}"

        updated = _BRANCH_TENGOD_RE.sub(_fix_branch_tengod, updated)

    return updated, fixes
