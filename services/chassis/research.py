"""Bounded retrieval before prediction; only retrieved URLs can become sources."""

import asyncio
import datetime

from input_guard import contains_credentials
from tools import ToolError, web_search_results


async def collect_research(messages: list, research_question: str | None = None) -> dict:
    questions = [str(m.get("content") or "") for m in messages
                 if isinstance(m, dict) and m.get("role") == "user"]
    current = questions[-1] if questions else ""
    use_previous = len(current) < 40 and len(questions) > 1
    previous = questions[-2] if use_previous else ""
    try:
        # Inspect the full inputs before slicing can remove a credential marker.
        # Check their join too: a label and its value may span two user turns.
        if (contains_credentials(current) or contains_credentials(previous + " " + current)
                or (research_question is not None and contains_credentials(research_question))):
            raise ToolError("检索输入含疑似凭证，已阻止外发")
        query = current[:500]
        if research_question and research_question != current:
            # The BFF resolves the same topic anchor for routing and retrieval.
            # Keep the newest question even when a long anchor needs truncation.
            anchor = research_question.removesuffix(current).strip()
            query = anchor[:200] + " " + current[:500]
        elif research_question is None and use_previous:
            query = previous[:200] + " " + query
        sources = await asyncio.wait_for(web_search_results(query, 5), timeout=30)
        status = "ok" if sources else "empty"
    except Exception:
        # No provider errors or credentials enter the model prompt or public stream.
        sources, status = [], "failed"
    return {"status": status, "sources": sources,
            "retrieved_at": datetime.datetime.now(datetime.timezone.utc).isoformat()}


def ground_header(header: dict, research: dict, lang: str) -> dict:
    result = dict(header)
    available = {item["url"]: item for item in research.get("sources", [])}
    grounded = []
    for citation in header.get("sources", []):
        source = available.get(citation.get("url"))
        if not source or any(s["url"] == source["url"] for s in grounded):
            continue
        grounded.append({"title": source["title"], "url": source["url"],
                         "published_at": source.get("published_at", ""),
                         "supports": str(citation.get("supports") or "")[:240]})
    result["sources"] = grounded
    if not grounded:
        result["credibility"] = "Low" if lang == "en" else "较低"
        result["credibility_reason"] = (
            "No usable retrieved citations support this report; treat it as an unverified scenario."
            if lang == "en" else "本轮未形成可追溯的检索依据，结论仅作为待核实的情景判断。"
        )
    elif result.get("credibility") in {"较高", "高", "High", "high"}:
        result["credibility"] = "Medium" if lang == "en" else "中等"
    return result
