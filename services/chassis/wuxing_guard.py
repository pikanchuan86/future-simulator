"""五行生克方向确定性校验与自动纠偏模块（<1ms，零额外模型调用）。

防线覆盖：
- 正文里出现「A 克/生/泄/耗 B」，且 A、B 为天干、地支、五行、十神或「日主/身」时，
  按本盘日主与五行生克关系计算确定性真值：
  1. 方向写反（如丁火日主「正财克丁火日主」->「丁火日主克正财」、「土生火」->「火生土」）：自动纠偏；
  2. 关系不成立（如「金生火」->「火克金」、「木克火」->「木生火」）：自动改为正确生克关系；
  3. 古文引号内、合法反克/反侮/过旺反象（如「金多火熄」「财多身弱」「反侮」「木多火塞」）、
     否定句（如「金不生火」）、合盘对方语境：绝不误杀；
  4. 含双元素干支柱或无法唯一判定的表述：放行并记录到 uncertain 列表写入 run_log，绝不硬改。
"""
from __future__ import annotations

import re

import ganzhi_guard

_STEMS = "甲乙丙丁戊己庚辛壬癸"
_BRANCHES = "子丑寅卯辰巳午未申酉戌亥"
_ELEMS = "木火土金水"

_PRODUCES = {"木": "火", "火": "土", "土": "金", "金": "水", "水": "木"}
_CONTROLS = {"木": "土", "土": "水", "水": "火", "火": "金", "金": "木"}
_PRODUCED_BY = {v: k for k, v in _PRODUCES.items()}
_CONTROLLED_BY = {v: k for k, v in _CONTROLS.items()}

_STEM_ELEM = ganzhi_guard._STEM_ELEM
_BRANCH_ELEM = ganzhi_guard._BRANCH_ELEM

# 单个可解析实体（按最长优先顺序匹配）
_TEN_GOD_ENTITY = r"正官|偏官|七杀|七煞|官杀|官星|正财|偏财|财星|食神|伤官|食伤|正印|偏印|枭神|枭印|印星|印绶|比肩|劫财|比劫"
_DAY_MASTER_ENTITY = rf"(?:[{_STEMS}][{_ELEMS}]?)?日主"
_STEM_ELEM_ENTITY = rf"[{_STEMS}][{_ELEMS}]"
_BRANCH_ELEM_ENTITY = rf"[{_BRANCHES}][{_ELEMS}]"
_PURE_ELEM_ENTITY = rf"[{_ELEMS}]气?"
_SINGLE_ENTITY = rf"(?:{_DAY_MASTER_ENTITY}|{_TEN_GOD_ENTITY}|{_STEM_ELEM_ENTITY}|{_BRANCH_ELEM_ENTITY}|{_PURE_ELEM_ENTITY})"

# 匹配「A (克|剋|生|泄|洩|耗) B」，前不接干支/否定字/星名词，后不接「星/运/年/月/日/时/格/局/人/命」等词缀
_RELATION_RE = re.compile(
    rf"(?<![{_STEMS}{_BRANCHES}{_ELEMS}不无难未非莫勿])"
    rf"({_SINGLE_ENTITY})"
    rf"([克剋生泄洩耗])"
    rf"({_SINGLE_ENTITY}|身)"
    rf"(?![星运行年月时格力平头属山候])"
)

# 复合双元素干支柱直接加生克动词（如「庚子克丁火」：庚金+子水双元素，不硬改，记录 uncertain）
_COMPOSITE_PILLAR_REL_RE = re.compile(
    rf"([{_STEMS}][{_BRANCHES}])(?:大?运|流年)?([克剋生泄洩耗])({_SINGLE_ENTITY}|身)"
)

_QUOTE_SPAN_RE = re.compile(r"「[^」]{1,200}」|『[^』]{1,200}』|“[^”]{1,200}”|\"[^\"\n]{1,200}\"")
_PARTNER_CONTEXT_RE = re.compile(r"对方|伴侣|另一半|配偶|他命|她命|合盘对象")

# 合法的反克、反侮、乘侮、过旺反象及通行命理成语白名单（绝不误杀）
_COUNTER_IDIOM_RE = re.compile(
    r"反克|反剋|反侮|相侮|乘侮|母多灭子|子旺母衰|木多火塞|火多土焦|土多金埋|金多水浊|水多木漂|"
    r"金多火熄|火多水干|水多土荡|土多木折|木坚金缺|财多身弱|身弱不任财|官多身弱|印多埋金|反过来克|反而克"
)

# 排除常见非五行生克日常词（如「火生生」「水生植物」「木克」等）及前导否定语境（「并非金生火」「不是金克火」）
_NON_METAPHYSICS_RE = re.compile(r"水生植物|木生火机|火生生|金生丽水|土生土长|金克丝|克星|生效|生活|生产|生命|生意|生计|生态")
_NEGATION_PREFIX_RE = re.compile(r"(?:不是|并非|绝非|不会|不能|不存在|谈不上|没有)\s*$")


def _ten_god_to_element(day_master: str, tg: str) -> str | None:
    me_e = _STEM_ELEM.get(day_master)
    if not me_e:
        return None
    if tg in ("比肩", "劫财", "比劫"):
        return me_e
    if tg in ("食神", "伤官", "食伤"):
        return _PRODUCES[me_e]
    if tg in ("正财", "偏财", "财星"):
        return _CONTROLS[me_e]
    if tg in ("正官", "偏官", "七杀", "七煞", "官杀", "官星"):
        return _CONTROLLED_BY[me_e]
    if tg in ("正印", "偏印", "枭神", "枭印", "印星", "印绶"):
        return _PRODUCED_BY[me_e]
    return None


def resolve_entity_element(entity: str, day_master: str | None) -> str | None:
    """将天干、地支、五行、十神或日主确定性换算为唯一五行（木/火/土/金/水）；无法唯一判定返回 None。"""
    s = (entity or "").strip()
    if not s:
        return None
    if s in ("日主", "身"):
        return _STEM_ELEM.get(day_master or "")
    if s.endswith("日主"):
        prefix = s[:-2]
        if len(prefix) == 1 and prefix in _STEM_ELEM:
            return _STEM_ELEM[prefix]
        if len(prefix) == 2 and prefix[0] in _STEM_ELEM and _STEM_ELEM[prefix[0]] == prefix[1]:
            return prefix[1]
        return None
    if len(s) == 2 and s[0] in _STEM_ELEM and s[1] in _ELEMS:
        return s[1] if _STEM_ELEM[s[0]] == s[1] else None
    if len(s) == 2 and s[0] in _BRANCH_ELEM and s[1] in _ELEMS:
        return s[1] if _BRANCH_ELEM[s[0]] == s[1] else None
    if len(s) == 1 and s in _ELEMS:
        return s
    if len(s) == 2 and s[0] in _ELEMS and s[1] == "气":
        return s[0]
    if day_master:
        return _ten_god_to_element(day_master, s)
    return None


def _sentence_around(text: str, start: int, end: int) -> str:
    s = max(0, text.rfind("。", 0, start) + 1, text.rfind("\n", 0, start) + 1)
    e = len(text)
    for stop in ("。", "！", "？", "\n"):
        idx = text.find(stop, end)
        if idx != -1 and idx < e:
            e = idx
    return text[s:e]


def _inside_spans(pos: int, spans: list[tuple[int, int]]) -> bool:
    return any(s <= pos < e for s, e in spans)


def _correct_relation(a: str, ea: str, verb: str, b: str, eb: str) -> tuple[str | None, str]:
    """根据真值五行 (ea, eb) 与陈述动词 verb 判定是否合法；不合法时返回 (replacement, reason)。"""
    # 规范化异体动词
    v = "克" if verb in ("克", "剋") else ("泄" if verb in ("泄", "洩") else verb)

    if ea == eb:
        # 同五行不属于生/克/泄/耗，无法唯一判断语义时交由调用方放行记 uncertain
        return None, "same_element_uncertain"

    if v == "生":
        if _PRODUCES[ea] == eb:
            return None, "ok"
        if _PRODUCES[eb] == ea:
            # 方向写反：如「土生火」->「火生土」
            if b == "身":
                return f"{a}泄身", "reversed_sheng"
            return f"{b}生{a}", "reversed_sheng"
        if _CONTROLS[ea] == eb:
            # 关系写错：如「火生金」->「火克金」
            return f"{a}克{b}", "wrong_verb_to_ke"
        if _CONTROLS[eb] == ea:
            # 方向与关系均错：如「金生火」->「火克金」
            if b == "身":
                return f"{a}耗身", "invalid_sheng_to_hao"
            return f"{b}克{a}", "invalid_sheng_to_reverse_ke"

    elif v == "克":
        if _CONTROLS[ea] == eb:
            return None, "ok"
        if _CONTROLS[eb] == ea:
            # 方向写反：如丁火日主「正财克丁火日主」->「丁火日主克正财」，「正财克身」->「正财耗身」
            if b == "身":
                return f"{a}耗身", "reversed_ke_on_shen"
            return f"{b}克{a}", "reversed_ke"
        if _PRODUCES[ea] == eb:
            return f"{a}生{b}", "wrong_verb_to_sheng"
        if _PRODUCES[eb] == ea:
            if b == "身":
                return f"{a}泄身", "invalid_ke_to_xie"
            return f"{b}生{a}", "invalid_ke_to_reverse_sheng"

    elif v == "泄":
        # 正确定义：B 生 A => A 泄 B（如土泄火、食神泄日主）
        if _PRODUCES[eb] == ea:
            return None, "ok"
        if _PRODUCES[ea] == eb:
            # 方向写反：如「火泄土」->「土泄火」
            if b == "身":
                return f"{a}生身", "reversed_xie_on_shen"
            return f"{b}泄{a}", "reversed_xie"
        if _CONTROLS[eb] == ea:
            # B 克 A => A 耗 B（如「正财泄丁火日主」->「正财耗丁火日主」）
            return f"{a}耗{b}", "wrong_verb_xie_to_hao"
        if _CONTROLS[ea] == eb:
            return f"{a}克{b}", "wrong_verb_xie_to_ke"

    elif v == "耗":
        # 正确定义：B 克 A => A 耗 B（如金耗火、正财耗身）；口语中也常兼容 B 生 A 的泄耗（食伤耗身）
        if _CONTROLS[eb] == ea or _PRODUCES[eb] == ea:
            return None, "ok"
        if _CONTROLS[ea] == eb:
            if b == "身":
                return f"{a}克身", "reversed_hao_on_shen"
            return f"{b}耗{a}", "reversed_hao"
        if _PRODUCES[ea] == eb:
            return f"{a}生{b}", "wrong_verb_hao_to_sheng"

    return None, "uncertain"


def verify_and_fix_wuxing(
    text: str,
    system_context: str = "",
) -> tuple[str, list[dict[str, object]], list[dict[str, object]]]:
    """校验并纠正正文中的五行生克泄耗方向错误。

    返回 (updated_text, fixes, uncertain)：
    - fixes: 已确定性纠偏的错误生克记录
    - uncertain: 无法唯一判定而原样放行的记录（供写入 run_log 观察）
    """
    if not text:
        return text, [], []

    truth = ganzhi_guard.parse_ground_truth(system_context)
    day_master: str | None = truth["day_master"]

    quote_spans = [(qm.start(), qm.end()) for qm in _QUOTE_SPAN_RE.finditer(text)]
    fixes: list[dict[str, object]] = []
    uncertain: list[dict[str, object]] = []

    # 先记录复合双元素干支柱直接加生克动词的未决表达（不改原文，仅记日志）
    for cm in _COMPOSITE_PILLAR_REL_RE.finditer(text):
        if _inside_spans(cm.start(), quote_spans):
            continue
        gz = cm.group(1)
        e_stem = _STEM_ELEM.get(gz[0])
        e_branch = _BRANCH_ELEM.get(gz[1])
        if e_stem and e_branch and e_stem != e_branch:
            uncertain.append(
                {
                    "kind": "composite_pillar_relation",
                    "raw": cm.group(0),
                    "reason": f"{gz}含{e_stem}/{e_branch}双五行，放行不硬改",
                }
            )

    def _check_match(m: re.Match[str]) -> str:
        raw = m.group(0)
        if _inside_spans(m.start(), quote_spans):
            return raw
        if _NON_METAPHYSICS_RE.search(text[max(0, m.start() - 2) : min(len(text), m.end() + 4)]):
            return raw
        if _NEGATION_PREFIX_RE.search(text[max(0, m.start() - 6) : m.start()]):
            return raw
        clause = _sentence_around(text, m.start(), m.end())
        if _PARTNER_CONTEXT_RE.search(clause):
            return raw
        if _COUNTER_IDIOM_RE.search(clause):
            return raw

        a, verb, b = m.group(1), m.group(2), m.group(3)
        ea = resolve_entity_element(a, day_master)
        eb = resolve_entity_element(b, day_master)
        if not ea or not eb:
            uncertain.append({"kind": "unresolved_entity", "raw": raw, "a": a, "b": b})
            return raw

        # 检查是否紧跟在双元素干支柱后且 A 只是其中地支一字（防误拆「庚子克丁火」中的「子克丁火」）
        if m.start() > 0 and text[m.start() - 1] in _STEMS and len(a) == 1:
            return raw

        replacement, reason = _correct_relation(a, ea, verb, b, eb)
        if reason == "ok":
            return raw
        if replacement is None:
            uncertain.append({"kind": reason, "raw": raw, "ea": ea, "eb": eb, "verb": verb})
            return raw

        fixes.append(
            {
                "kind": "wuxing_direction",
                "reason": reason,
                "raw": raw,
                "fixed": replacement,
                "ea": ea,
                "eb": eb,
            }
        )
        return replacement

    updated = _RELATION_RE.sub(_check_match, text)
    return updated, fixes, uncertain
