"""工具层:内建 web_search / web_fetch。"""

import html
import re
from urllib.parse import urljoin, urlsplit

import httpx

from input_guard import contains_credentials
from settings import (
    PROXY_URL,
    TAVILY_KEY,
)


class ToolError(RuntimeError):
    pass


# ------------------------------------------------------------------ 内建

_WEB_TOOLS = [
    {
        "name": "web_search",
        "description": "联网搜索。用于核实实时/可变的事实(新闻、数据、近况)。返回标题+摘要+URL。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "搜索关键词"},
                "max_results": {"type": "integer", "default": 5},
            },
            "required": ["query"],
        },
    },
    {
        "name": "web_fetch",
        "description": "抓取一个网页 URL 的正文文本(截断)。用于读取来源原文。",
        "parameters": {
            "type": "object",
            "properties": {"url": {"type": "string"}},
            "required": ["url"],
        },
    },
]

_proxy_client: httpx.AsyncClient | None = None


def proxy_client() -> httpx.AsyncClient:
    global _proxy_client
    if _proxy_client is None:
        _proxy_client = httpx.AsyncClient(
            proxy=PROXY_URL or None,
            trust_env=False,
            timeout=httpx.Timeout(30.0, connect=10.0),
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (jianlian-chassis)"},
        )
    return _proxy_client


async def web_search_results(query: str, max_results: int = 5) -> list[dict]:
    """Keep provider results structured for grounding, without model-written URLs."""
    if contains_credentials(query):
        raise ToolError("检索输入含疑似凭证，已阻止外发")
    if not TAVILY_KEY:
        raise ToolError("web_search 未配置(缺 TAVILY_API_KEY)")
    try:
        resp = await proxy_client().post(
            "https://api.tavily.com/search",
            follow_redirects=False,
            json={
                "api_key": TAVILY_KEY,
                "query": query,
                "max_results": max(1, min(8, int(max_results or 5))),
                "include_answer": False,
            },
        )
    except (httpx.HTTPError, httpx.InvalidURL):
        # Transport and redirect errors can contain raw credential-bearing URLs.
        raise ToolError("web_search 请求失败") from None
    if resp.status_code != 200:
        # Providers can echo credentials in error bodies; expose only the status.
        raise ToolError(f"web_search HTTP {resp.status_code}")
    results = resp.json().get("results") or []
    sources = []
    seen = set()
    for item in results:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        try:
            parsed = urlsplit(url)
        except ValueError:
            continue
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or url in seen:
            continue
        seen.add(url)
        sources.append({
            "title": str(item.get("title") or parsed.hostname)[:180],
            "url": url[:1000],
            "content": str(item.get("content") or "")[:1000],
            "published_at": str(item.get("published_date") or "")[:40],
        })
    return sources[:max(1, min(8, int(max_results or 5)))]


async def web_search(query: str, max_results: int = 5) -> str:
    results = await web_search_results(query, max_results)
    if not results:
        return "没有搜到结果。"
    return "\n".join(
        f"- {item['title']}\n  {item['content']}\n  URL: {item['url']}" for item in results
    )


_TAG_RE = re.compile(r"<(script|style|noscript)[\s\S]*?</\1>|<[^>]+>", re.I)


def _guard_fetch_url(url: str) -> None:
    if contains_credentials(url):
        raise ToolError("抓取地址含疑似凭证，已阻止外发")
    if not re.match(r"^https?://", url or "", re.I):
        raise ToolError("URL 必须以 http(s):// 开头")
    try:
        parsed = urlsplit(url)
        if not parsed.hostname or parsed.username is not None:
            raise ValueError
    except ValueError:
        raise ToolError("URL 无效或包含凭证") from None


async def web_fetch(url: str) -> str:
    # Inspect every redirect before requesting it; httpx otherwise follows it
    # internally, bypassing the input guard. Keep its usual 20-redirect limit.
    for redirects in range(21):
        _guard_fetch_url(url)
        try:
            resp = await proxy_client().get(url, follow_redirects=False)
        except (httpx.HTTPError, httpx.InvalidURL):
            raise ToolError("web_fetch 请求失败") from None
        if not resp.has_redirect_location:
            break
        if redirects == 20:
            raise ToolError("web_fetch 重定向次数过多")
        try:
            url = urljoin(url, resp.headers["location"])
        except ValueError:
            raise ToolError("web_fetch 重定向地址无效") from None
    if resp.status_code >= 400:
        raise ToolError(f"web_fetch HTTP {resp.status_code}")
    text = _TAG_RE.sub(" ", resp.text)
    text = html.unescape(re.sub(r"\s+", " ", text)).strip()
    if not text:
        return "(页面无可读文本)"
    return text[:6000]


# ------------------------------------------------------------- 意图 → 工具

async def tools_for_intent(intent: str):
    """返回 (工具schema列表, 名字→执行函数映射)。检索类只读工具,进程内执行。"""
    specs = list(_WEB_TOOLS)
    dispatch = {
        "web_search": lambda a: web_search(a.get("query", ""), a.get("max_results", 5)),
        "web_fetch": lambda a: web_fetch(a.get("url", "")),
    }
    return specs, dispatch
