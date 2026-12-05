"""Read-only Web MCP tools exposed to the DeepSeek Harness runtime."""

from mcp.server.fastmcp import FastMCP

from tools import web_fetch as fetch_impl
from tools import web_search as search_impl

mcp = FastMCP("jianlian-web")


@mcp.tool()
async def web_search(query: str, max_results: int = 5) -> str:
    """联网搜索实时或可变事实，返回标题、摘要和真实 URL。"""
    return await search_impl(query, max_results)


@mcp.tool()
async def web_fetch(url: str) -> str:
    """读取一个 http(s) 网页的正文文本。"""
    return await fetch_impl(url)


if __name__ == "__main__":
    mcp.run(transport="stdio")
