"""本机古籍 SQLite FTS5 毫秒级检索模块（零外网依赖、支持简繁归一化、未配置 DB 时优雅降级）。

索引构建（仅在本机运行，生成的 .db 不进入代码仓库）：
    python3 classics_rag.py --build /path/to/library /path/to/classics.db
"""
from __future__ import annotations

import os
import re
import sqlite3
import sys
from pathlib import Path

# 命理古籍高频繁→简归一化表（建索引与查询两侧统一归一化，彻底解决简繁互搜漏召回）
_T2S_MAP = str.maketrans(
    "財祿權殺機陰陽宮運馬鳳龍門傷實貴貧賤壽絕華蓋驛沖離兌論賦經鑑詮會歲節氣濕洩剋貪貞輔鉞鈴羅書傳斷應驗當與無為從來時發變動專進退難樂愛憂驚險禍福壽長遠近前後內外開關頭體點線面數象術義理總綱雜餘補評註釋卷頁條則稱謂說講談觀聽聞見顯隱明暗剛柔強弱盛衰旺相休囚死墓庫絕胎養",
    "财禄权杀机阴阳宫运马凤龙门伤实贵贫贱寿绝华盖驿冲离兑论赋经鉴诠会岁节气湿泄克贪贞辅钺铃罗书传断应验当与无为从来时发变动专进退难乐爱忧惊险祸福寿长远近前后内外开关头体点线面数象术义理总纲杂余补评注释卷页条则称谓说讲谈观听闻见显隐明暗刚柔强弱盛衰旺相休囚死墓库绝胎养",
)

# 允许建索引的传统命理与易学经典白名单（确保绝不把任何个人档案、日记或现代精编编入索引）
_ALLOWED_BOOK_PREFIXES = (
    "滴天髓",
    "子平真诠",
    "穷通宝鉴",
    "千里命稿",
    "神峰通考",
    "渊海子平",
    "三命通会",
    "紫微斗数全书",
    "鬼谷子两头钳",
    "玉照神应真经",
    "周易",
    "道德经",
)

# 高价值命理实体提取正则（日柱、十神格局、星曜、古书名、卦象等）
_BOOK_RE = re.compile(r"(滴天髓|子平真诠|穷通宝鉴|千里命稿|神峰通考|渊海子平|三命通会|紫微斗数全书|鬼谷子|玉照神应|周易|道德经)")
_DAY_PILLAR_RE = re.compile(r"([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])(?:日柱|日主|生|人|命)?")
_TOPIC_RE = re.compile(
    r"(正官|七杀|偏官|正财|偏财|食神|伤官|正印|偏印|枭神|比肩|劫财|阳刃|羊刃|建禄|月劫|曲直|炎上|稼穑|从革|润下|从杀|从财|从儿|化气|调候|用神|喜神|忌神|大运|流年|桃花|驿马|华盖|天乙贵人|魁罡|空亡|三合|六冲|刑害|紫微|天机|太阳|武曲|天同|廉贞|天府|太阴|贪狼|巨门|天相|天梁|七杀|破军|化禄|化权|化科|化忌)"
)
# 白话生活问法 -> 古籍核心术数词映射（用户不用专业术语也能精准捞出对应古诀）
_LIFE_TOPIC_MAP: tuple[tuple[re.Pattern[str], tuple[str, ...]], ...] = (
    (re.compile(r"换工作|跳槽|升职|事业|创业|职场|辞职|求职|谈薪|发展|合作|合伙"), ("正官", "食神", "大运")),
    (re.compile(r"财运|赚钱|发财|投资|副业|理财|收入|买房|破财"), ("正财", "偏财", "用神")),
    (re.compile(r"感情|婚姻|恋爱|结婚|对象|另一半|正缘|分手|复合|桃花"), ("桃花", "六冲", "正官")),
    (re.compile(r"健康|身体|生病|睡眠|压力|焦虑|手术"), ("调候", "用神", "刑害")),
    (re.compile(r"明年|后年|今年|未来|运势|转运|什么时候|时机|哪年"), ("大运", "流年")),
)
_BAZI_IN_SYS_RE = re.compile(r"四柱：([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])\s+([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])\s+([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])\s+([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])")
_ZIWEI_MAJORS = ("紫微", "天机", "太阳", "武曲", "天同", "廉贞", "天府", "太阴", "贪狼", "巨门", "天相", "天梁", "七杀", "破军")
_MING_LINE_RE = re.compile(r"· 命宫\[[^\]]*\][^\n]*?:\s*([^|\n]*)")
_WIKI_NOISE_RE = re.compile(r"<!--[\s\S]*?-->|\{\{[\s\S]*?\}\}|\{\|[\s\S]*?\|\}|'''|''|<[^>]+>")


def normalize_zh(text: str) -> str:
    return (text or "").translate(_T2S_MAP)


_GZ = r"[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]"
_DAY_HOUR_RE = re.compile(rf"({_GZ})日({_GZ})时")
_DAY_HOUR_START_RE = re.compile(rf"^({_GZ})日({_GZ})时")
# 日时断末尾六日共用总诗/西江月起句（用于把第 6 条单日柱与末尾通用总诗干净分开）
_CLOSING_POEM_RE = re.compile(
    r"(?<=。)(?=(?:[甲乙丙丁戊己庚辛壬癸]日(?:时逢|时临|[子丑寅卯辰巳午未申酉戌亥]时)|[子丑寅卯辰巳午未申酉戌亥]时[甲乙丙丁戊己庚辛壬癸]日|诗曰|西江月))"
)
_CJK_GAP_RE = re.compile(r"(?<=[\u4e00-\u9fff，。；：！？、（）「」『』])\s+(?=[\u4e00-\u9fff，。；：！？、（）「」『』])")


def _clean_passage(text: str) -> str:
    cleaned = _WIKI_NOISE_RE.sub(" ", text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    # 消除古籍原文因折行导致的汉字间多余空格（如「流年大运 皆同论」->「流年大运皆同论」）
    cleaned = _CJK_GAP_RE.sub("", cleaned)
    return cleaned


def _split_sentence_chunks(text: str, max_len: int = 280) -> list[str]:
    """按完整句读边界切段，严禁从半句或诗诀中间硬切导致主语与限定条件丢失。"""
    if len(text) <= max_len:
        return [text]
    sentences = [s.strip() for s in re.split(r"(?<=[。！？])", text) if s.strip()]
    if not sentences:
        return [text]
    chunks: list[str] = []
    cur = ""
    for sent in sentences:
        if len(sent) > max_len:
            if cur:
                chunks.append(cur)
                cur = ""
            # 单句超长时按分号/逗号保底切分，不从词中腰斩
            sub_parts = [p.strip() for p in re.split(r"(?<=[；，])", sent) if p.strip()]
            sub_cur = ""
            for p in sub_parts:
                if sub_cur and len(sub_cur) + len(p) > max_len:
                    chunks.append(sub_cur)
                    sub_cur = p
                else:
                    sub_cur += p
            if sub_cur:
                chunks.append(sub_cur)
            continue
        if cur and len(cur) + len(sent) > max_len:
            chunks.append(cur)
            cur = sent
        else:
            cur += sent
    if cur:
        chunks.append(cur)
    return chunks


def _trim_complete_sentences(text: str, max_len: int = 260) -> str:
    """在句读边界处截断超长段落，避免把古文或诗诀截成残句。"""
    if len(text) <= max_len:
        return text
    window = text[:max_len]
    for sep in ("。", "！", "？", "；"):
        idx = window.rfind(sep)
        if idx >= 60:
            return window[: idx + 1]
    return window + "…"


def _cjk_bigrams(text: str) -> str:
    """将连续汉字切分为 2-gram 词元，让 SQLite FTS5 unicode61 对中文短语实现毫秒级精准命中。"""
    norm = normalize_zh(text)
    tokens: list[str] = []
    for run in re.findall(r"[\u4e00-\u9fff]+|[A-Za-z0-9]+", norm):
        if run.isascii():
            tokens.append(run.lower())
        elif len(run) == 1:
            tokens.append(run)
        else:
            for i in range(len(run) - 1):
                tokens.append(run[i : i + 2])
    return " ".join(tokens)


def _split_day_hour_entries(text: str, heading: str) -> list[tuple[str, str, str, str]]:
    """把《三命通会》等「六X日XX时断」多日柱并排段落按单日柱拆成独立条目。

    返回 [(chunk_text, chunk_heading, day_pillar, hour_pillar), ...]。
    非日时断段落原样返回 [(text, heading, "", "")]。
    """
    matches = list(_DAY_HOUR_RE.finditer(text))
    if not matches:
        return [(text, heading, "", "")]

    # 判断是否为单条或成组日时断（标题含「时断」、行首即为 XX日YY时、或同段内含 >=2 条同日干同时柱的日时断）
    is_table_heading = "时断" in (heading or "")
    starts_with_dh = matches[0].start() == 0
    # 统计同一 (日干, 时柱) 下出现多少个不同日柱
    group_days: dict[tuple[str, str], set[str]] = {}
    for m in matches:
        dp, hp = m.group(1), m.group(2)
        group_days.setdefault((dp[0], hp), set()).add(dp)
    has_multi_pillar_group = any(len(ds) >= 2 for ds in group_days.values())

    if not (is_table_heading or starts_with_dh or has_multi_pillar_group):
        return [(text, heading, "", "")]

    entries: list[tuple[str, str, str, str]] = []
    # 段首位于第一条 XX日YY时 之前的总论/总诗（六日共用）
    if matches[0].start() > 0:
        intro = text[: matches[0].start()].strip()
        if len(intro) >= 16:
            entries.append((intro, heading, "", ""))

    for i, m in enumerate(matches):
        dp, hp = m.group(1), m.group(2)
        start = m.start()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        seg = text[start:end].strip()
        if not seg:
            continue

        # 如果是本组最后一条单日柱，把紧跟其后的「六日共用总诗/西江月」拆出为通用条目
        closing_poem = ""
        if i == len(matches) - 1:
            pm = _CLOSING_POEM_RE.search(seg)
            if pm and pm.start() >= 12:
                closing_poem = seg[pm.start() :].strip()
                seg = seg[: pm.start()].strip()

        dh_label = f"{dp}日{hp}时"
        sub_heading = (
            heading
            if dh_label in (heading or "")
            else (f"{heading}·{dh_label}" if heading else dh_label)
        )
        if len(seg) >= 10:
            entries.append((seg, sub_heading, dp, hp))
        if len(closing_poem) >= 16:
            poem_heading = f"{heading}·总诗" if heading else f"{dp[0]}日{hp}时总诗"
            entries.append((closing_poem, poem_heading, "", ""))

    return entries or [(text, heading, "", "")]


def build_classics_db(
    source_dir: str | Path | list[str | Path],
    db_path: str | Path,
) -> dict[str, int]:
    sources = [source_dir] if isinstance(source_dir, (str, Path)) else list(source_dir)
    md_files: list[Path] = []
    for item in sources:
        p = Path(item)
        if p.is_file() and p.suffix == ".md":
            md_files.append(p)
        elif p.is_dir():
            md_files.extend(sorted(p.glob("*.md")))

    dst = Path(db_path)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        dst.unlink()

    conn = sqlite3.connect(str(dst))
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute(
        """
        CREATE TABLE passages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book TEXT NOT NULL,
            heading TEXT NOT NULL,
            text TEXT NOT NULL,
            day_pillar TEXT NOT NULL DEFAULT '',
            hour_pillar TEXT NOT NULL DEFAULT ''
        )
        """
    )
    conn.execute("CREATE INDEX idx_passages_day_hour ON passages (day_pillar, hour_pillar)")
    conn.execute(
        """
        CREATE VIRTUAL TABLE passages_fts USING fts5(
            book_tok,
            body_tok,
            content='',
            tokenize='unicode61'
        )
        """
    )

    books_indexed = 0
    passages_indexed = 0

    for md in md_files:
        if not md.name.startswith(_ALLOWED_BOOK_PREFIXES):
            continue
        book_name = md.stem
        raw = md.read_text(encoding="utf-8", errors="replace")
        books_indexed += 1
        cur_heading = ""
        buf: list[str] = []

        def flush_buf():
            nonlocal passages_indexed
            if not buf:
                return
            joined = _clean_passage("".join(buf))
            buf.clear()
            if len(joined) < 12:
                return
            for entry_text, entry_heading, dp, hp in _split_day_hour_entries(joined, cur_heading):
                min_len = 10 if dp else 16
                for chunk in _split_sentence_chunks(entry_text, max_len=280):
                    if len(chunk) < min_len:
                        continue
                    cur = conn.execute(
                        "INSERT INTO passages (book, heading, text, day_pillar, hour_pillar) VALUES (?, ?, ?, ?, ?)",
                        (book_name, entry_heading, chunk, dp, hp),
                    )
                    rowid = cur.lastrowid
                    conn.execute(
                        "INSERT INTO passages_fts (rowid, book_tok, body_tok) VALUES (?, ?, ?)",
                        (rowid, _cjk_bigrams(book_name), _cjk_bigrams(entry_heading + " " + chunk)),
                    )
                    passages_indexed += 1

        for line in raw.splitlines():
            s = line.strip()
            if not s:
                flush_buf()
                continue
            if s.startswith("#") or (s.startswith("=") and s.endswith("=")):
                flush_buf()
                cur_heading = _clean_passage(s.strip("#= "))[:48]
                continue
            # 遇到新的单日柱起行（如「丁酉日甲辰时…」）先刷新前一条，确保单日柱天然独立
            if buf and _DAY_HOUR_START_RE.match(s):
                flush_buf()
            buf.append(s)
            # 仅在完整句末且段落较长、且非尚未收束的日时断块时刷新
            if sum(len(x) for x in buf) >= 260 and s[-1] in "。！？" and "时断" not in cur_heading:
                flush_buf()
        flush_buf()

    conn.commit()
    conn.close()
    return {"books": books_indexed, "passages": passages_indexed}


def _db_path() -> Path | None:
    raw = os.environ.get("CLASSICS_DB_PATH", "").strip()
    if not raw:
        return None
    p = Path(raw)
    return p if p.is_file() else None


def _has_pillar_columns(conn: sqlite3.Connection) -> bool:
    cols = {row[1] for row in conn.execute("PRAGMA table_info(passages)").fetchall()}
    return "day_pillar" in cols and "hour_pillar" in cols


def lookup_day_hour_passages(
    day_pillar: str,
    hour_pillar: str,
    *,
    limit: int = 1,
    db_path: str | Path | None = None,
) -> list[dict[str, str]]:
    """按命主精确日柱+时柱直查独立日时断条目（绝不混入其他日柱）。"""
    path = Path(db_path) if db_path else _db_path()
    if not path or not path.is_file() or not day_pillar or not hour_pillar:
        return []
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=0.5)
        if not _has_pillar_columns(conn):
            conn.close()
            return []
        rows = conn.execute(
            """
            SELECT book, heading, text, day_pillar, hour_pillar
            FROM passages
            WHERE day_pillar = ? AND hour_pillar = ?
            ORDER BY CASE WHEN book = '三命通会' THEN 0 ELSE 1 END, id ASC
            LIMIT ?
            """,
            (day_pillar, hour_pillar, limit * 3),
        ).fetchall()
        conn.close()
    except Exception:
        return []

    hits: list[dict[str, str]] = []
    seen_prefix: set[str] = set()
    for book, heading, text, dp, hp in rows:
        sig = text[:28]
        if sig in seen_prefix:
            continue
        seen_prefix.add(sig)
        hits.append({
            "book": book,
            "heading": heading,
            "text": _trim_complete_sentences(text, max_len=260),
            "day_pillar": dp,
            "hour_pillar": hp,
        })
        if len(hits) >= limit:
            break
    return hits


def search_classics(
    terms: list[str],
    *,
    book_hint: str = "",
    day_pillar: str = "",
    hour_pillar: str = "",
    limit: int = 3,
    db_path: str | Path | None = None,
) -> list[dict[str, str]]:
    path = Path(db_path) if db_path else _db_path()
    if not path or not path.is_file():
        return []

    clean_terms = [t.strip() for t in terms if len(t.strip()) >= 2]
    if not clean_terms:
        return []

    # 每个关键词转为 bigram 短语查询，组合 OR/AND 匹配
    phrase_exprs: list[str] = []
    for t in clean_terms[:6]:
        bg = _cjk_bigrams(t)
        if bg:
            phrase_exprs.append(f'body_tok:"{bg}"')
    if not phrase_exprs:
        return []

    fts_query = " OR ".join(phrase_exprs)
    if book_hint:
        book_bg = _cjk_bigrams(book_hint)
        if book_bg:
            fts_query = f'(book_tok:"{book_bg}") AND ({fts_query})'

    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=0.5)
        has_pillars = _has_pillar_columns(conn)
        if has_pillars and day_pillar:
            if hour_pillar:
                rows = conn.execute(
                    """
                    SELECT p.book, p.heading, p.text, p.day_pillar, p.hour_pillar
                    FROM passages_fts f
                    JOIN passages p ON p.id = f.rowid
                    WHERE passages_fts MATCH ?
                      AND (p.day_pillar = '' OR (p.day_pillar = ? AND (p.hour_pillar = '' OR p.hour_pillar = ?)))
                    ORDER BY bm25(passages_fts)
                    LIMIT ?
                    """,
                    (fts_query, day_pillar, hour_pillar, limit * 4),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT p.book, p.heading, p.text, p.day_pillar, p.hour_pillar
                    FROM passages_fts f
                    JOIN passages p ON p.id = f.rowid
                    WHERE passages_fts MATCH ?
                      AND (p.day_pillar = '' OR p.day_pillar = ?)
                    ORDER BY bm25(passages_fts)
                    LIMIT ?
                    """,
                    (fts_query, day_pillar, limit * 4),
                ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT p.book, p.heading, p.text
                FROM passages_fts f
                JOIN passages p ON p.id = f.rowid
                WHERE passages_fts MATCH ?
                ORDER BY bm25(passages_fts)
                LIMIT ?
                """,
                (fts_query, limit * 4),
            ).fetchall()
        conn.close()
    except Exception:
        return []

    hits: list[dict[str, str]] = []
    seen_prefix: set[str] = set()
    for row in rows:
        book, heading, text = row[0], row[1], row[2]
        dp = row[3] if len(row) > 3 else ""
        hp = row[4] if len(row) > 4 else ""
        sig = text[:32]
        if sig in seen_prefix:
            continue
        seen_prefix.add(sig)
        hits.append({
            "book": book,
            "heading": heading,
            "text": _trim_complete_sentences(text, max_len=260),
            "day_pillar": dp,
            "hour_pillar": hp,
        })
        if len(hits) >= limit:
            break
    return hits


def extract_classics_context(
    user_text: str,
    system_text: str = "",
    *,
    limit: int = 2,
    db_path: str | Path | None = None,
) -> str:
    """根据当前用户问题与命盘四柱，在 <5ms 内从本机 11 部古籍库抽取最贴切的 2 条原文作为内部参证。"""
    path = Path(db_path) if db_path else _db_path()
    if not path or not path.is_file():
        return ""

    norm_q = normalize_zh(user_text)
    book_match = _BOOK_RE.search(norm_q)
    book_hint = book_match.group(1) if book_match else ""

    terms: list[str] = []
    # 1) 用户直接问到的术数概念/格局/星曜
    for m in _TOPIC_RE.finditer(norm_q):
        w = m.group(1)
        if w not in terms:
            terms.append(w)

    # 2) 从已起盘的四柱中提取命主精确日柱与时柱
    day_pillar = ""
    hour_pillar = ""
    bazi_m = _BAZI_IN_SYS_RE.search(system_text or "")
    if bazi_m:
        day_pillar = bazi_m.group(3)
        hour_pillar = bazi_m.group(4)
        day_hour = f"{day_pillar}日{hour_pillar}时"
        if day_hour not in terms:
            terms.append(day_hour)
        if f"{day_pillar}日" not in terms:
            terms.append(f"{day_pillar}日")

    # 3) 白话生活问法自动补充对应术数关键词（不挤占日柱与显式术语），确保纯白话提问也能命中古籍原句
    for pat, mapped in _LIFE_TOPIC_MAP:
        if pat.search(norm_q):
            for w in mapped:
                if w not in terms:
                    terms.append(w)
                    if len(terms) >= 6:
                        break
        if len(terms) >= 6:
            break

    if not terms:
        dp_m = _DAY_PILLAR_RE.search(norm_q)
        if dp_m:
            terms.append(dp_m.group(1))

    hits: list[dict[str, str]] = []
    seen_sigs: set[str] = set()

    # 优先精确直查命主本日柱+本时辰独立日时断（绝不召回其他日柱）
    if day_pillar and hour_pillar and not book_hint:
        for h in lookup_day_hour_passages(day_pillar, hour_pillar, limit=1, db_path=path):
            sig = h["text"][:32]
            if sig not in seen_sigs:
                seen_sigs.add(sig)
                hits.append(h)

    remain = max(1, limit - len(hits))
    if terms:
        search_hits = search_classics(
            terms,
            book_hint=book_hint,
            day_pillar=day_pillar,
            hour_pillar=hour_pillar,
            limit=remain + 1,
            db_path=path,
        )
        if not search_hits and book_hint:
            search_hits = search_classics(
                terms,
                book_hint="",
                day_pillar=day_pillar,
                hour_pillar=hour_pillar,
                limit=remain + 1,
                db_path=path,
            )
        for h in search_hits:
            if len(hits) >= limit:
                break
            sig = h["text"][:32]
            if sig not in seen_sigs:
                seen_sigs.add(sig)
                hits.append(h)

    # 4) 已起紫微盘时，按命宫主星（空宫取所借对宫主星）从《紫微斗数全书》真本补 1 条原文参证；
    #    库里没有该书（旧库）时自然返回空，不影响八字参证。
    ming_m = _MING_LINE_RE.search(system_text or "")
    if ming_m:
        stars = [st for st in _ZIWEI_MAJORS if st in ming_m.group(1)][:2]
        zw_terms = (["".join(stars)] if len(stars) == 2 else []) + stars
        if zw_terms:
            seen = {h["text"][:32] for h in hits}
            for h in search_classics(zw_terms, book_hint="紫微斗数全书", limit=1, db_path=path):
                if h["text"][:32] not in seen:
                    hits.append(h)

    if not hits:
        return ""

    lines = [
        "【本机古籍原典参证（维基文库等公版真实原文片段。可在关键断语处挑最贴题的一句点睛：先提书名与短句，立刻翻成通俗大白话。引用须逐字照抄某一条里连续的一段，不得改字、不得删去中间分句拼接、不得把特定格局/日时诗诀当成岁运通则；不贴题则不用，严禁编造或堆砌文言）】"
    ]
    for h in hits:
        loc = f"《{h['book']}》" + (f"·{h['heading']}" if h["heading"] else "")
        lines.append(f"- {loc}：{h['text']}")
    return "\n".join(lines)


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--build":
        # 兼容：--build <dir> <db> 或 --build <dir1> [dir2/file2 ...] <db>
        sources = sys.argv[2:-1]
        out_db = sys.argv[-1]
        stats = build_classics_db(sources, out_db)
        print(f"Built classics FTS5 DB: {stats['books']} books, {stats['passages']} passages -> {out_db}")
    else:
        print("Usage: python3 classics_rag.py --build <library_dir_or_file>... <output_db_path>")
        raise SystemExit(1)
