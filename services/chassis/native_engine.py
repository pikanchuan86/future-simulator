"""Native OpenAI-compatible streaming & tool-calling engine for Jianlian Chassis.

Replaces the heavy DeepSeek Harness Node.js subprocess bridge (:8791) with an
in-process streaming loop talking directly to oMLX (:8805), giving 0ms cold-start
across Ziwei readings, normal chats, real-time web searches, and future scenarios.
"""

import asyncio
import datetime
import json
import re
import time
import uuid

import httpx

import classics_rag
import futurecard
import ganzhi_guard
import promptkit
import quote_guard
import wuxing_guard
import settings
import tools
from providers import ProviderError
from research import collect_research, ground_header
from runlog import append_run_log

_REALTIME_SEARCH_RE = re.compile(
    r"今天|昨天|昨日|明天|刚刚|最新|新闻|股价|汇率|天气|实时|搜索|查一下|查证|现价|目前多少|"
    r"\b(?:today|yesterday|latest|breaking|news|price|weather|search|current)\b",
    re.IGNORECASE,
)

OPENAI_WEB_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search recent public web facts, news, prices, or current events.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Concise search query"},
                    "max_results": {"type": "integer", "minimum": 1, "maximum": 6},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_fetch",
            "description": "Fetch readable text from a specific public http(s) URL.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string", "description": "Target http or https URL"},
                },
                "required": ["url"],
            },
        },
    },
]


def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _load_soul() -> str:
    try:
        return settings.SOUL_PATH.read_text(encoding="utf-8", errors="replace").strip()
    except Exception:
        return ""


def _needs_web_tools(body: dict, intent: str, last_user: str) -> bool:
    if intent != "normal":
        return False
    custom_system = str(body.get("system") or "").strip()
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    if metadata.get("ziweiMode") is True or ("紫微" in custom_system or "紫薇" in custom_system or "刘伯温" in custom_system or "东方朔" in custom_system):
        return False
    return bool(settings.TAVILY_KEY and _REALTIME_SEARCH_RE.search(last_user))


def _build_messages(body: dict, intent: str, lang: str, research: dict | None) -> list[dict]:
    if intent == "future":
        soul = _load_soul()
        sys_prompt = soul or promptkit._IDENTITY_RULE
        return [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": promptkit.build_run_prompt(body, research=research)},
        ]

    custom_system = str(body.get("system") or "").strip()
    persona_text = promptkit.load_persona(str(body.get("persona") or ""))
    today = datetime.date.today().isoformat()
    if custom_system and ("紫微" in custom_system or "紫薇" in custom_system or "刘伯温" in custom_system or "东方朔" in custom_system):
        last_user = ""
        raw_msgs = body.get("messages") if isinstance(body.get("messages"), list) else []
        for item in reversed(raw_msgs):
            if isinstance(item, dict) and item.get("role") == "user":
                last_user = str(item.get("content") or "")
                break
        classics_note = classics_rag.extract_classics_context(last_user, custom_system, limit=2)
        # 严格保持 custom_system 静态前缀置顶，把每日变动的日期与按需古籍放在末尾，吃满 oMLX 8GB KV Prefix Cache
        has_chart = "【已起好确定性原盘" in custom_system
        style_tail = (
            "\n\n【输出纪律（务必严格遵守）】"
            "1）首行用 `> 一句话直接点明核心结论`，再分 2-3 个 `### 简短小标题`，每段 2-4 句，严禁四级标题或冗长嵌套列表，全文精炼在 420-620 字；"
            "2）务必从上方真实公版古籍原文（《滴天髓》《穷通宝鉴》或【本机古籍原典参证】中的《渊海子平》《三命通会》《子平真诠》《紫微斗数全书》等）中挑最贴题的一句点睛：先提书名与逐字照抄的连续短句，立刻接一句接地气的大白话译解；不得改字、不得删减中间分句拼接、不得把特定日时格局诗诀（如「日禄归时」「六甲生人禄在寅」）当成岁运通则，严禁把标明「精编参考」的内容当古籍原文引用。"
            if has_chart
            else ""
        )
        sys_prompt = (
            custom_system
            + f"\n\n【当前真实日期】今天是 {today}（今年是 {today[:4]} 年）。严禁把今年说成过去的年份。\n"
            + "【身份与技术边界】你是「刘伯温」，绝不自称「建联」「东方朔」或披露底层大模型名称（如 Qwen/千问/DeepSeek/OpenAI 等）。"
            + (f"\n\n{classics_note}" if classics_note else "")
            + style_tail
        )
    else:
        parts = [
            f"(今天是 {today}。)",
            promptkit._IDENTITY_RULE,
            "你是「刘伯温」，温和、笃定、讲大白话的紫微斗数与八字命理师。",
        ]
        if lang == "en":
            parts.append("Respond ENTIRELY in English.")
        if persona_text:
            parts.append("【参考思维框架（仅借鉴分析方法，严禁冒充本人）】\n" + persona_text)
        sys_prompt = "\n\n".join(parts)

    msgs: list[dict] = [{"role": "system", "content": sys_prompt}]
    raw_messages = body.get("messages") if isinstance(body.get("messages"), list) else []
    for m in raw_messages[-20:]:
        if not isinstance(m, dict):
            continue
        role = m.get("role")
        if role not in ("user", "assistant"):
            continue
        content = str(m.get("content") or "")[:8000]
        if content:
            msgs.append({"role": role, "content": content})
    return msgs


async def _stream_completion(
    client: httpx.AsyncClient,
    messages: list[dict],
    *,
    tool_defs: list[dict] | None,
    send,
    metrics: dict,
    run_log: dict,
    t0: float,
    emit_text: bool = True,
    max_tokens: int = 4096,
    read_timeout: float | None = None,
) -> tuple[str, list[dict]]:
    """Stream one OpenAI chat completion, returning (text, accumulated tool_calls)."""
    llm_t0 = time.monotonic()
    payload: dict = {
        "model": settings.DIRECT_LLM_MODEL or settings.HARNESS_MODEL,
        "messages": messages,
        "stream": True,
        "max_tokens": max_tokens,
        "chat_template_kwargs": {"enable_thinking": False},
        "reasoning": {"effort": "none"},
        "stream_options": {"include_usage": True},
    }
    if tool_defs:
        payload["tools"] = tool_defs
        payload["tool_choice"] = "auto"

    headers = {"Content-Type": "application/json"}
    if settings.DIRECT_LLM_KEY:
        headers["Authorization"] = f"Bearer {settings.DIRECT_LLM_KEY}"

    text_parts: list[str] = []
    tool_calls_by_index: dict[int, dict] = {}

    async with client.stream(
        "POST",
        settings.DIRECT_LLM_BASE + "/chat/completions",
        headers=headers,
        json=payload,
        timeout=httpx.Timeout(connect=5.0, read=read_timeout or settings.MAX_SECONDS, write=30.0, pool=10.0),
    ) as resp:
        if resp.status_code != 200:
            detail = (await resp.aread()).decode("utf-8", "ignore")[:400]
            raise ProviderError(f"Native LLM HTTP {resp.status_code}: {detail}")
        async for raw in resp.aiter_lines():
            line = raw.strip()
            if not line or not line.startswith("data:"):
                continue
            data_str = line[5:].strip()
            if data_str == "[DONE]":
                break
            try:
                chunk = json.loads(data_str)
            except json.JSONDecodeError:
                continue
            usage = chunk.get("usage")
            if isinstance(usage, dict):
                details = usage.get("prompt_tokens_details")
                if isinstance(details, dict) and isinstance(details.get("cached_tokens"), int):
                    run_log["cached_tokens"] = details["cached_tokens"]
            choices = chunk.get("choices")
            if not isinstance(choices, list) or not choices:
                continue
            delta = choices[0].get("delta") if isinstance(choices[0], dict) else None
            if not isinstance(delta, dict):
                continue

            content = str(delta.get("content") or "")
            if content:
                text_parts.append(content)
                if emit_text:
                    if metrics["first_text_ms"] is None:
                        metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
                    await send({"type": "text", "text": content})

            for tc in delta.get("tool_calls") or []:
                if not isinstance(tc, dict):
                    continue
                idx = int(tc.get("index") or 0)
                entry = tool_calls_by_index.setdefault(
                    idx,
                    {"id": "", "type": "function", "function": {"name": "", "arguments": ""}},
                )
                if tc.get("id"):
                    entry["id"] = str(tc["id"])
                fn = tc.get("function")
                if isinstance(fn, dict):
                    if fn.get("name"):
                        entry["function"]["name"] += str(fn["name"])
                    if fn.get("arguments"):
                        entry["function"]["arguments"] += str(fn["arguments"])

    run_log["llm_calls"] = int(run_log.get("llm_calls", 0)) + 1
    run_log["llm_ms"] = int(run_log.get("llm_ms", 0)) + int((time.monotonic() - llm_t0) * 1000)
    calls = [tool_calls_by_index[k] for k in sorted(tool_calls_by_index) if tool_calls_by_index[k]["function"]["name"]]
    return "".join(text_parts), calls


async def _execute_tool(name: str, raw_args: str) -> str:
    try:
        args = json.loads(raw_args) if raw_args else {}
        if not isinstance(args, dict):
            args = {}
    except json.JSONDecodeError:
        args = {}
    try:
        if name == "web_search":
            return await asyncio.wait_for(
                tools.web_search(str(args.get("query") or ""), int(args.get("max_results") or 5)),
                timeout=30.0,
            )
        if name == "web_fetch":
            return await asyncio.wait_for(tools.web_fetch(str(args.get("url") or "")), timeout=30.0)
        return f"未知工具: {name}"
    except Exception as exc:
        return f"工具调用失败: {str(exc)[:200]}"


async def generate_followups(
    client: httpx.AsyncClient,
    question: str,
    answer: str,
    *,
    has_chart: bool = False,
) -> list[str]:
    """基于本轮真实问题与刚生成的回答，通过本机 oMLX 快速联想 3 条强关联追问（~400ms）。"""
    q = str(question or "").strip()[:800]
    a = str(answer or "").strip()[:2400]
    if not q or not a:
        return []

    sys_prompt = (
        "你负责根据「用户刚才的问题」和「刘伯温刚给出的回答」，站在用户第一人称视角，"
        "联想出 3 个最自然、与本轮内容强关联、用户看完回答后最想立刻追问的问题。\n"
        "硬性规则：\n"
        "1. 每条必须直接扣住本轮问题或回答里刚提到的具体人物、具体事件、具体月份/年份、具体风险点或具体建议；\n"
        "2. 严禁输出泛泛套话（绝不要笼统问「看看今年财运」「那感情怎么走」「今年哪几个月最关键」）；\n"
        "3. 每条 8-22 个汉字，口语自然，像真人顺口接着问的话；\n"
        + (
            "4. 当前尚未拿到生辰起盘，3 条追问中可保留 1 条围绕对方刚才的困惑继续深聊，其余紧扣报生辰/校对时辰细节；\n"
            if not has_chart
            else ""
        )
        + '只输出严格 JSON 字符串数组，如 ["问题1", "问题2", "问题3"]，不要任何解释、标号或代码块。'
    )
    user_msg = f"【用户刚才的问题】\n{q}\n\n【刘伯温刚才的回答】\n{a}"

    payload = {
        "model": settings.DIRECT_LLM_MODEL or settings.HARNESS_MODEL,
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_msg},
        ],
        "stream": False,
        "max_tokens": 200,
        "temperature": 0.45,
        "chat_template_kwargs": {"enable_thinking": False},
        "reasoning": {"effort": "none"},
    }
    headers = {"Content-Type": "application/json"}
    if settings.DIRECT_LLM_KEY:
        headers["Authorization"] = f"Bearer {settings.DIRECT_LLM_KEY}"

    try:
        resp = await client.post(
            settings.DIRECT_LLM_BASE + "/chat/completions",
            headers=headers,
            json=payload,
            timeout=httpx.Timeout(connect=3.0, read=12.0, write=10.0, pool=5.0),
        )
        if resp.status_code != 200:
            return []
        data = resp.json()
        raw = str(data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
    except Exception:
        return []

    return _parse_followup_list(raw)


def _parse_followup_list(raw: str) -> list[str]:
    if not raw:
        return []
    out: list[str] = []

    def clean_item(s: str) -> str:
        text = s.strip()
        text = re.sub(r"^(?:[-•*]\s+|\d+[.、)）]\s*)", "", text)
        text = text.strip(" \"'「」『』[](),，")
        return text.strip()

    m = re.search(r"\[[\s\S]*\]", raw)
    if m:
        try:
            parsed = json.loads(m.group(0))
            if isinstance(parsed, list):
                for item in parsed:
                    if isinstance(item, str):
                        c = clean_item(item)
                        if 4 <= len(c) <= 36 and c not in out:
                            out.append(c)
        except Exception:
            pass

    if not out:
        for line in raw.splitlines():
            c = clean_item(line)
            if 4 <= len(c) <= 36 and c not in out:
                out.append(c)

    return out[:3]


async def run_native_loop(client: httpx.AsyncClient, body: dict, emit) -> None:
    """Native 3-layer loop: Next -> Chassis -> oMLX (0ms subprocess cold-start)."""
    started_at, t0 = _utc_now(), time.monotonic()
    metadata = body.get("metadata") if isinstance(body.get("metadata"), dict) else {}
    request_id = str(metadata.get("requestId") or uuid.uuid4())
    session_id = str(metadata.get("sessionId") or "")[:80] or None
    conversation_id = str(metadata.get("conversationId") or "")[:80] or None
    intent = str(body.get("intent") or "normal")
    lang = str(body.get("lang") or "zh")
    model_spec = body.get("model") if isinstance(body.get("model"), dict) else {}
    provider_key = str(model_spec.get("provider") or "") or "default"
    metrics = {"first_text_ms": None, "tool_calls": 0}
    run_log: dict = {
        "request_id": request_id,
        "started_at": started_at,
        "intent": intent,
        "model": settings.DIRECT_LLM_MODEL or settings.HARNESS_MODEL,
        "service_tier": settings.HARNESS_SERVICE_TIER or None,
        "provider": provider_key,
        "worker": "native-omlx",
        "fallback_used": False,
        "session_id": session_id,
        "conversation_id": conversation_id,
    }
    routing = metadata.get("intentRouting")
    if isinstance(routing, dict):
        run_log["intent_routing"] = {
            k: routing[k]
            for k in ("kind", "source", "reason", "durationMs", "confidence", "model",
                      "rulesKind", "jevKind", "disagreement", "policyVersion")
            if k in routing and (routing[k] is None or isinstance(routing[k], (str, int, float)))
        }

    def done_meta(duration_ms: int, structured: bool) -> dict:
        return {
            "requestId": request_id,
            "sessionId": session_id,
            "conversationId": conversation_id,
            "durationMs": duration_ms,
            "firstTextMs": metrics["first_text_ms"],
            "toolCalls": metrics["tool_calls"],
            "structured": structured,
            "engine": "native-omlx",
        }

    try:
        await emit({"type": "run", "text": "started", "meta": {
            "requestId": request_id, "sessionId": session_id, "conversationId": conversation_id, "engine": "native-omlx",
        }})

        last_user = ""
        for message in body.get("messages") if isinstance(body.get("messages"), list) else []:
            if isinstance(message, dict) and message.get("role") == "user":
                last_user = str(message.get("content") or "")

        if promptkit.is_model_identity_question(last_user):
            metrics["first_text_ms"] = int((time.monotonic() - t0) * 1000)
            await emit({"type": "text", "text": promptkit.public_identity_answer(lang)})
            duration_ms = int((time.monotonic() - t0) * 1000)
            await emit({"type": "done", "text": "", "meta": done_meta(duration_ms, False)})
            run_log.update({"status": "ok", "duration_ms": duration_ms,
                            "first_text_ms": metrics["first_text_ms"], "tool_calls": 0, "structured": False})
            return

        research = None
        if intent == "future":
            await emit({"type": "status", "text": "正在检索公开资料…"})
            metrics["tool_calls"] += 1
            context = body.get("context") if isinstance(body.get("context"), dict) else {}
            rq = context.get("researchQuestion")
            research_t0 = time.monotonic()
            research = await collect_research(body.get("messages") or [], rq if isinstance(rq, str) else None)
            run_log.update({
                "research_ms": int((time.monotonic() - research_t0) * 1000),
                "research_status": research["status"],
                "retrieved_sources": len(research["sources"]),
            })
            await emit({
                "type": "status",
                "text": "资料已取得，正在分析可能路径…" if research["sources"] else "联网资料暂不可得，正在整理待核实的情景判断…",
            })

        messages = _build_messages(body, intent, lang, research)
        use_tools = _needs_web_tools(body, intent, last_user)
        full_text = ""

        # 最多 2 轮工具调用（实时搜索/抓取），否则单轮直接流式完成
        for step in range(3):
            step_tools = OPENAI_WEB_TOOLS if (use_tools and step < 2) else None
            text, calls = await _stream_completion(
                client,
                messages,
                tool_defs=step_tools,
                send=emit,
                metrics=metrics,
                run_log=run_log,
                t0=t0,
                emit_text=True,
            )
            if not calls:
                full_text = text.strip()
                break

            # 模型请求调用只读工具：若本轮已有中间残稿先撤回，执行工具后继续生成
            if text:
                await emit({"type": "text_replace", "text": ""})
            messages.append({"role": "assistant", "content": text or None, "tool_calls": calls})
            for call in calls[:3]:
                fn_name = call["function"]["name"]
                metrics["tool_calls"] += 1
                await emit({"type": "status", "text": promptkit.tool_status(fn_name)})
                result_text = await _execute_tool(fn_name, call["function"]["arguments"])
                messages.append({
                    "role": "tool",
                    "tool_call_id": call.get("id") or f"call_{step}_{metrics['tool_calls']}",
                    "content": result_text[:6000],
                })

        if not full_text:
            raise ProviderError("Native LLM returned empty output")

        # 确定性干支/十神一致性校验 + 五行生克方向校验 + 古文引文硬门禁（合计 <1ms）：
        # 1) 防止大运干支误写成流年干支、相对年份换运/首末年错位、天干/地支十神配错；
        # 2) 防止五行生克泄耗方向写反或关系不成立（如丁火日主「正财克丁火日主」->「丁火日主克正财」、「金生火」->「火克金」）；
        # 3) 所有标书名/古书引号必须逐字命中本轮注入的公版古籍原文且不串日柱，否则自动去书名和引号转为平实转述。
        if intent == "normal" and messages and messages[0].get("role") == "system":
            sys_ctx = str(messages[0].get("content") or "")
            if "紫微" in sys_ctx or "八字" in sys_ctx or "刘伯温" in sys_ctx:
                updated_text, ganzhi_fixes = ganzhi_guard.verify_and_fix_ganzhi(full_text, sys_ctx)
                updated_text, wuxing_fixes, wuxing_uncertain = wuxing_guard.verify_and_fix_wuxing(updated_text, sys_ctx)
                updated_text, quote_verified, quote_fixes = quote_guard.verify_and_fix_quotes(updated_text, sys_ctx)
                if ganzhi_fixes:
                    run_log["ganzhi_fixes"] = ganzhi_fixes
                if wuxing_fixes:
                    run_log["wuxing_fixes"] = wuxing_fixes
                if wuxing_uncertain:
                    run_log["wuxing_uncertain"] = wuxing_uncertain
                if quote_verified:
                    run_log["quote_guard_verified"] = len(quote_verified)
                if quote_fixes:
                    run_log["quote_guard_fixes"] = quote_fixes
                if updated_text != full_text:
                    full_text = updated_text
                    await emit({"type": "text_replace", "text": full_text})

        header = futurecard.extract_future_header(full_text) if intent == "future" else None
        if intent == "future" and not header:
            run_log["repair_used"] = True
            repair_t0 = time.monotonic()
            await emit({"type": "status", "text": "正在校准结论结构…"})
            try:
                repair_text, _ = await _stream_completion(
                    client,
                    [
                        {"role": "system", "content": promptkit._IDENTITY_RULE},
                        {"role": "user", "content": futurecard.repair_prompt(lang, full_text, research)},
                    ],
                    tool_defs=None,
                    send=emit,
                    metrics=metrics,
                    run_log=run_log,
                    t0=t0,
                    emit_text=False,
                    max_tokens=1024,
                    read_timeout=45.0,
                )
                header = futurecard.extract_future_header(repair_text)
            except Exception:
                header = None
            run_log["repair_ms"] = int((time.monotonic() - repair_t0) * 1000)

        if intent == "future" and not header:
            header = futurecard.fallback_future_header(full_text, lang)
        if header and research is not None:
            header = ground_header(header, research, lang)
        if header:
            await emit({"type": "result", "text": "", "data": header})

        duration_ms = int((time.monotonic() - t0) * 1000)
        await emit({"type": "done", "text": "", "meta": done_meta(duration_ms, bool(header))})
        run_log.update({
            "status": "ok",
            "duration_ms": duration_ms,
            "first_text_ms": metrics["first_text_ms"],
            "tool_calls": metrics["tool_calls"],
            "structured": bool(header),
        })
    except asyncio.CancelledError:
        run_log.update({
            "status": "cancelled",
            "duration_ms": int((time.monotonic() - t0) * 1000),
            "first_text_ms": metrics["first_text_ms"],
            "tool_calls": metrics["tool_calls"],
        })
        raise
    except Exception as exc:
        run_log.update({
            "status": "timeout" if isinstance(exc, (TimeoutError, asyncio.TimeoutError)) else "error",
            "duration_ms": int((time.monotonic() - t0) * 1000),
            "first_text_ms": metrics["first_text_ms"],
            "tool_calls": metrics["tool_calls"],
            "error": str(exc)[:300],
        })
        raise
    finally:
        append_run_log(run_log)
