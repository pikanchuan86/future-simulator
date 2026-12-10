"""确定性干支一致性校验与自动纠偏模块（<1ms，零额外模型调用）。

防止模型在长段回复中把大运干支误写成流年干支（如把「2027丁未年」误写成「2027是庚子年」），
或把相对年份（今年/明年/后年）配错天干地支、或把明确年份归错到非当步的八字十年大运。
"""
from __future__ import annotations

import datetime
import re

_STEMS = "甲乙丙丁戊己庚辛壬癸"
_BRANCHES = "子丑寅卯辰巳午未申酉戌亥"
_GZ = r"[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]"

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

# 4) 从系统提示词解析当前锚点年份、八字十年大运表、各年紫微大限/流月干支
_SYS_CUR_YEAR_RE = re.compile(r"今年是\s*((?:19|20)\d{2})\s*年")
_SYS_DAYUN_STEP_RE = re.compile(rf"({_GZ})\((\d{{4}})-(\d{{4}})/")
_SYS_HORO_BLOCK_RE = re.compile(
    rf"\[[^\]]*?((?:19|20)\d{{2}})\s+({_GZ})年[^\]]*\]([\s\S]*?)(?=\n\[|\n【|\Z)"
)
_SYS_DECADAL_RE = re.compile(rf"大限：({_GZ})")
_SYS_MONTHLY_RE = re.compile(rf"该月流月：({_GZ})")

_BIRTH_CONTEXT_RE = re.compile(r"出生|生于|本命|年柱|八字|立春前|腊月|正月")
_TRANSITION_RE = re.compile(r"从.*?(?:过渡|切换|换入|交入|交接|转入|到|转向)")


def year_ganzhi(year: int) -> str:
    """按干支纪年精确计算公历年份对应的流年干支（如 2026->丙午, 2027->丁未, 2028->戊申）。"""
    return _STEMS[(year - 4) % 10] + _BRANCHES[(year - 4) % 12]


def parse_ground_truth(system_context: str, today_year: int | None = None) -> dict:
    """从排盘引擎注入的 system_context 解析确定性年份、大运与大限真值。"""
    ctx = system_context or ""
    cur_m = _SYS_CUR_YEAR_RE.search(ctx)
    cur_year = int(cur_m.group(1)) if cur_m else (today_year or datetime.date.today().year)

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
        "dayun_steps": dayun_steps,
        "decadal_by_year": decadal_by_year,
        "monthly_by_year": monthly_by_year,
    }


def active_dayun_for_year(dayun_steps: list[tuple[str, int, int]], year: int) -> str | None:
    for gz, start_y, end_y in dayun_steps:
        if start_y <= year <= end_y:
            return gz
    return None


def verify_and_fix_ganzhi(
    text: str,
    system_context: str = "",
    *,
    today_year: int | None = None,
) -> tuple[str, list[dict[str, object]]]:
    """校验并确定性纠偏回复正文中的干支纪年与大运归属笔误。

    返回 (corrected_text, fixes)；无偏差时原样返回且 fixes=[]。
    """
    if not text:
        return text, []

    truth = parse_ground_truth(system_context, today_year=today_year)
    cur_year: int = truth["current_year"]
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
        def _fix_year_dayun(m: re.Match[str]) -> str:
            year = int(m.group(1))
            verb = m.group(2)
            stated = m.group(3)
            suffix = m.group(4)
            expected = active_dayun_for_year(dayun_steps, year)
            if not expected or stated == expected:
                return m.group(0)
            # 放行明确的跨运过渡句（如「2028年从庚子运过渡到己亥运」）
            clause_start = max(0, updated.rfind("。", 0, m.start()) + 1, updated.rfind("\n", 0, m.start()) + 1)
            clause_end = len(updated)
            for stop in ("。", "！", "？", "\n"):
                idx = updated.find(stop, m.end())
                if idx != -1 and idx < clause_end:
                    clause_end = idx
            clause = updated[clause_start:clause_end]
            if expected in clause and _TRANSITION_RE.search(clause):
                return m.group(0)
            fixes.append({"kind": "year_dayun", "year": year, "stated": stated, "expected": expected})
            return f"{m.group(1)}{verb}{expected}{suffix}"

        updated = _YEAR_DAYUN_RE.sub(_fix_year_dayun, updated)

    return updated, fixes
