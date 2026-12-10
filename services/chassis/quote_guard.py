"""古文引文确定性硬门禁模块（<1ms，零额外模型调用）。

将回答中所有带有古籍书名号或「古书/原文/原话」引用的引号片段，
与本轮系统上下文里真实注入的公版古籍原文（《滴天髓》《穷通宝鉴》及【本机古籍原典参证】）
做简繁归一化、去标点后的连续子串比对：
- 匹配真实原文（且书名兼容）-> 原样放行，计入 verified；
- 对不上原文（拼接跳句、改字、编造或把「现代白话精编参考」当古书原句引用）-> 自动去掉书名号与引号改为平实转述，并记录到 fixes。
- 普通对话比喻引号（如「库里存粮」「卡住」「换挡点」）绝不误伤。
"""
from __future__ import annotations

import re

import classics_rag

# 补充高频异体/繁体字映射，确保维基文库繁简混排与简体回答零误杀
_EXTRA_T2S = str.maketrans(
    "萬頃閨裡這於為無與書數論煞煆刲懷跨虛騎繫猛欺鍛反眾顯鄉焚滅昭融孝忠窮嫡固靜翕闢司潤燥艮坤卑蓄愁畏晦幫剛健清銳乾贏輸軟溫扶社稷救靈熱寒通河滯根透奔濟弱達津龍功神合象真見當從來時發變動專進退難樂愛憂驚險禍福長遠近前後內外開關頭體點線面義理總綱雜餘補評註釋卷頁條則稱謂說講談觀聽聞顯隱明暗剛柔強弱盛衰旺相休囚死墓庫絕胎養財祿權機陰陽宮運馬鳳門傷實貴貧賤壽華蓋驛沖離兌賦經鑑詮會歲節氣濕洩剋貪貞輔鉞鈴羅傳斷應驗",
    "万顷闺里这于为无与书数论杀煅刲怀跨虚骑系猛欺锻反众显乡焚灭昭融孝忠穷嫡固静翕辟司润燥艮坤卑蓄愁畏晦帮刚健清锐干赢输软温扶社稷救灵热寒通河滞根透奔济弱达津龙功神合象真见当从来时发变动专进退难乐爱忧惊险祸福长远近前后内外开关头体点线面义理总纲杂余补评注释卷页条则称谓说讲谈观听闻显隐明暗刚柔强弱盛衰旺相休囚死墓库绝胎养财禄权机阴阳宫运马凤门伤实贵贫贱寿华盖驿冲离兑赋经鉴诠会岁节气湿泄克贪贞辅钺铃罗传断应验",
)
_STRIP_PUNCT_RE = re.compile(r"[\s，。、；：！？「」『』“”\"'‘’（）()《》〈〉·—\-–~…,.!?;:*_`|]")

_KNOWN_BOOKS = (
    "紫微斗数全书|紫微斗数全集|紫微斗数骨髓赋|骨髓赋|太微赋|滴天髓|穷通宝鉴|"
    "子平真诠|渊海子平|三命通会|千里命稿|神峰通考|玉照神应真经|鬼谷子两头钳|鬼谷子|周易|道德经"
)

# 引号片段（允许内部或外侧包裹 ** 加粗）
_QUOTED_CORE = (
    r"(?:\*\*)?"
    r"(?:「([^」\n]{4,180})」|『([^』\n]{4,180})』|“([^”\n]{4,180})”|\"([^\"\n]{4,180})\")"
    r"(?:\*\*)?"
)

# 模式 1：带《书名》的古籍引用，如「《三命通会》讲「……」」「《穷通宝鉴》说二月丁火"先庚后甲"」
_BOOK_CITATION_RE = re.compile(
    rf"《((?:{_KNOWN_BOOKS})[^》\n]{{0,24}})》([^。！？\n《》「」『』“”\"]{{0,28}}?){_QUOTED_CORE}"
)

# 书名与引号之间的引语连接词检测（避免把同句后半段普通比喻如「说明你天生有『库里存粮』」误判为古籍引文）
_CITATION_BRIDGE_RE = re.compile(r"(?:^\s*[：:—\-]*\s*$|云|曰|讲|写道|提到|指出|原话|原文|歌|诗|赋|所言|说(?!明)|称|载|：|:|——)")
# 模式 2：泛称「古书云 / 古诀说 / 古籍原话 / 总诗」+ 引号，如「古书云「府相朝垣千钟食禄」」
_GENERIC_ANCIENT_RE = re.compile(
    rf"(?:古书|古籍|古诀|古云|古人云|古法云|古诗|总诗|原典|原文|原话)(?:中|里)?(?:又)?(?:云|说|讲|曰|有言|提到|指出|载|写道|是)?[：:\s—\-]*{_QUOTED_CORE}"
)

# 解析系统提示词里的真实公版原文段落（显式排除【紫微要义参考】与系统人设示例）
_RAG_SECTION_RE = re.compile(r"【本机古籍原典参证[^\n]*】\n([\s\S]*?)(?=\n\n【|\Z)")
_RAG_BULLET_RE = re.compile(r"^-\s*《([^》]+)》(?:·([^：:]{0,60}))?[：:]\s*(.+)$", re.MULTILINE)
_BAZI_SECTION_RE = re.compile(r"【子平八字双盘合参[^\n]*】\n([\s\S]*?)(?=\n\n【|\Z)")
_BAZI_CLASSIC_LINE_RE = re.compile(r"^《(滴天髓|穷通宝鉴)》[^：:]{0,24}[：:]\s*(.+)$", re.MULTILINE)

_GZ = r"[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]"
_SYS_FOUR_PILLARS_RE = re.compile(rf"四柱：({_GZ})\s+({_GZ})\s+({_GZ})\s+({_GZ})")
_DH_MARKER_RE = re.compile(rf"({_GZ})日({_GZ})时")
_CLOSING_POEM_RESET_RE = re.compile(
    r"(?:[甲乙丙丁戊己庚辛壬癸]日(?:时逢|时临|[子丑寅卯辰巳午未申酉戌亥]时)|[子丑寅卯辰巳午未申酉戌亥]时[甲乙丙丁戊己庚辛壬癸]日|诗曰|西江月)"
)


def extract_user_day_hour(system_context: str) -> tuple[str, str]:
    m = _SYS_FOUR_PILLARS_RE.search(system_context or "")
    return (m.group(3), m.group(4)) if m else ("", "")


def normalize_for_match(text: str) -> str:
    """简繁与异体字归一 + 去标点空白，用于确定性连续子串比对。"""
    s = classics_rag.normalize_zh(text or "").translate(_EXTRA_T2S)
    return _STRIP_PUNCT_RE.sub("", s)


def extract_authorized_passages(system_context: str) -> list[dict[str, str]]:
    """仅抽取本轮真实公版古籍原文（滴天髓/穷通宝鉴 + 本机古籍原典参证），绝不纳入精编参考或提示词示例。"""
    ctx = system_context or ""
    passages: list[dict[str, str]] = []

    bazi_m = _BAZI_SECTION_RE.search(ctx)
    if bazi_m:
        for m in _BAZI_CLASSIC_LINE_RE.finditer(bazi_m.group(1)):
            book = m.group(1).strip()
            raw = m.group(2).strip()
            if raw:
                passages.append({"book": book, "text": raw, "norm": normalize_for_match(raw)})

    rag_m = _RAG_SECTION_RE.search(ctx)
    if rag_m:
        for m in _RAG_BULLET_RE.finditer(rag_m.group(1)):
            book = m.group(1).strip()
            heading = (m.group(2) or "").strip()
            raw = m.group(3).strip()
            if raw:
                passages.append({"book": book, "heading": heading, "text": raw, "norm": normalize_for_match(raw)})

    return passages


def _book_matches(stated_book: str, source_book: str) -> bool:
    """兼容同一古籍的不同底本与篇名后缀（如「三命通会·卷六」匹配「三命通会-原Agent全本」）。"""
    sb = normalize_for_match(stated_book.split("·")[0].split("-")[0])
    src = normalize_for_match(source_book.split("·")[0].split("-")[0])
    if not sb or not src:
        return True
    if sb in src or src in sb:
        return True
    # 《骨髓赋》《太微赋》均收录于《紫微斗数全书》
    if sb in ("骨髓赋", "太微赋", "紫微斗数骨髓赋") and "紫微斗数全书" in src:
        return True
    return False


def _belongs_to_other_day_pillar(
    nq: str,
    passage: dict[str, str],
    user_day: str,
    user_hour: str,
) -> bool:
    """判断命中的日时断子串是否属于其他日柱（如命主丁酉日甲辰时却引用了丁亥日甲辰时的「申辰年月，大贵」）。"""
    if not user_day:
        return False
    for qm in _DH_MARKER_RE.finditer(nq):
        if qm.group(1) != user_day or (user_hour and qm.group(2) != user_hour):
            return True
    heading = passage.get("heading", "")
    hm = _DH_MARKER_RE.search(heading)
    if hm and (hm.group(1) != user_day or (user_hour and hm.group(2) != user_hour)):
        return True
    norm_text = passage["norm"]
    idx = norm_text.find(nq)
    if idx >= 0:
        prefix = norm_text[: idx + len(nq)]
        dh_hits = list(_DH_MARKER_RE.finditer(prefix))
        if dh_hits:
            last_dh = dh_hits[-1]
            dp, hp = last_dh.group(1), last_dh.group(2)
            between = prefix[last_dh.end() : idx]
            if not _CLOSING_POEM_RESET_RE.search(between):
                if dp != user_day or (user_hour and hp != user_hour):
                    return True
    return False


def _match_quote_in_sources(
    quote: str,
    stated_book: str | None,
    passages: list[dict[str, str]],
    user_day: str = "",
    user_hour: str = "",
) -> tuple[bool, str]:
    """检查引文是否为本轮已授权古籍原文的连续子串，且未串用其他日柱的日时断。"""
    nq = normalize_for_match(quote)
    if len(nq) < 4:
        return True, "too_short"
    if not passages:
        return False, "no_authorized_sources"

    matched_any_book = False
    matched_wrong_pillar = False
    for p in passages:
        if nq in p["norm"]:
            if _belongs_to_other_day_pillar(nq, p, user_day, user_hour):
                matched_wrong_pillar = True
                continue
            matched_any_book = True
            if not stated_book or _book_matches(stated_book, p["book"]):
                return True, p["book"]

    if matched_wrong_pillar and not matched_any_book:
        return False, "wrong_day_pillar"
    if matched_any_book:
        return False, "book_mismatch"
    return False, "not_verbatim_in_sources"


def _extract_quote_text(m: re.Match[str], start_group: int) -> str:
    for idx in range(start_group, start_group + 4):
        val = m.group(idx)
        if val is not None:
            return val.strip().strip("*").strip()
    return ""


def _paraphrase_fallback(quote: str, stated_book: str | None) -> str:
    clean_q = quote.strip().strip("。，、；：")
    if stated_book and any(k in stated_book for k in ("紫微", "骨髓", "太微")):
        return f"按紫微通行看法，{clean_q}"
    return f"按传统命理看法，{clean_q}"


def verify_and_fix_quotes(
    text: str,
    system_context: str = "",
) -> tuple[str, list[dict[str, str]], list[dict[str, str]]]:
    """古文引文硬门禁校验。

    返回 (updated_text, verified_quotes, blocked_fixes)：
    - verified_quotes: 通过逐字子串校验的合法古籍引文
    - blocked_fixes: 未通过校验、已去掉书名与引号改为转述的记录
    """
    if not text:
        return text, [], []

    passages = extract_authorized_passages(system_context)
    user_day, user_hour = extract_user_day_hour(system_context)
    verified: list[dict[str, str]] = []
    fixes: list[dict[str, str]] = []

    verified_spans: list[tuple[int, int]] = []

    def _check_book_citation(m: re.Match[str]) -> str:
        book = m.group(1).strip()
        bridge = m.group(2)
        if not _CITATION_BRIDGE_RE.search(bridge):
            return m.group(0)
        quote = _extract_quote_text(m, 3)
        ok, info = _match_quote_in_sources(quote, book, passages, user_day=user_day, user_hour=user_hour)
        if ok:
            verified.append({"book": book, "matched_source": info, "quote": quote})
            verified_spans.append((m.start(), m.end()))
            return m.group(0)
        fixes.append({"book": book, "quote": quote, "reason": info})
        return _paraphrase_fallback(quote, book)

    updated = _BOOK_CITATION_RE.sub(_check_book_citation, text)

    def _check_generic_ancient(m: re.Match[str]) -> str:
        # 避免重复统计已被模式 1 校验放行的同一处引文（如「《三命通会》讲…原话是：『…』」）
        if any(s <= m.start() < e for s, e in verified_spans):
            return m.group(0)
        quote = _extract_quote_text(m, 1)
        ok, info = _match_quote_in_sources(quote, None, passages, user_day=user_day, user_hour=user_hour)
        if ok:
            verified.append({"book": "古籍原典", "matched_source": info, "quote": quote})
            return m.group(0)
        fixes.append({"book": "泛称古书", "quote": quote, "reason": info})
        return _paraphrase_fallback(quote, None)

    updated = _GENERIC_ANCIENT_RE.sub(_check_generic_ancient, updated)

    return updated, verified, fixes
