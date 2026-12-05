"""Chassis 配置:全部走环境变量,密钥从 ~/.hermes/.env 复用(与 wrapper 同约定)。"""

import os
from pathlib import Path

HERMES_HOME = Path(os.environ.get("HERMES_HOME", Path.home() / ".hermes")).expanduser()
PROJECT_ROOT = Path(__file__).resolve().parents[2]
AGENT_DIR = PROJECT_ROOT / "services" / "agent"


def _load_env_file(path: Path) -> None:
    """把 ~/.hermes/.env 里未设置的键补进 os.environ(不覆盖已有)。"""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        if key and key not in os.environ:
            os.environ[key] = value.strip().strip('"').strip("'")


_load_env_file(HERMES_HOME / ".env")

PORT = int(os.environ.get("CHASSIS_PORT", "8790"))
ENGINE = os.environ.get("CHASSIS_ENGINE", "deepseek-harness").strip()
HARNESS_URL = os.environ.get("DEEPSEEK_HARNESS_URL", "http://127.0.0.1:8791").rstrip("/")
HARNESS_MODEL = os.environ.get("HARNESS_MODEL", "local-qwen")
HARNESS_SERVICE_TIER = os.environ.get("HARNESS_SERVICE_TIER", "")
TOKEN = os.environ.get("HERMES_WRAPPER_TOKEN", "").strip()
if not TOKEN:
    token_path = Path(os.environ.get("WRAPPER_TOKEN_FILE", HERMES_HOME / "wrapper.token"))
    if token_path.is_file():
        TOKEN = token_path.read_text(encoding="utf-8").strip()

# 可选的旧 OAuth provider 代理。当前本机启动配置把实际请求限制在薄 loop provider,
# 这里仅为回滚保留,不代表本机仍运行 Hermes ACP。
LEGACY_URL = os.environ.get("CHASSIS_LEGACY_URL", "http://127.0.0.1:8788").rstrip("/")
PROXY_PROVIDERS = {
    p.strip() for p in os.environ.get(
        "CHASSIS_PROXY_PROVIDERS", ""
    ).split(",") if p.strip()
}

SOUL_PATH = Path(os.environ.get("CHASSIS_SOUL", AGENT_DIR / "SOUL.md"))
PERSONA_DIR = Path(os.environ.get("WRAPPER_PERSONA_DIR", AGENT_DIR / "personas"))

RUN_LOG_PATH = Path(
    os.environ.get("WRAPPER_RUN_LOG", HERMES_HOME / "logs/jianlian-runs.jsonl")
).expanduser()
EVENT_LOG_PATH = Path(
    os.environ.get("WRAPPER_EVENT_LOG", HERMES_HOME / "logs/jianlian-events.jsonl")
).expanduser()

MAX_SECONDS = max(45, int(os.environ.get("CHASSIS_MAX_SECONDS", os.environ.get("WRAPPER_MAX_SECONDS", "150"))))
MAX_TOOL_ROUNDS = int(os.environ.get("CHASSIS_MAX_TOOL_ROUNDS", "6"))
TOOL_TIMEOUT = int(os.environ.get("CHASSIS_TOOL_TIMEOUT", "40"))
MAX_CONCURRENT_RUNS = int(os.environ.get("CHASSIS_MAX_RUNS", "8"))

# 出境流量(tavily/web_fetch)走的代理;国内模型 API 直连
PROXY_URL = os.environ.get("CHASSIS_PROXY_URL", os.environ.get("WRAPPER_PROXY_URL", ""))

# MCP server 启动命令(node 脚本路径)
MCP_ZIWEI = os.environ.get("CHASSIS_MCP_ZIWEI", "/root/ziwei-mcp/server.js")
MCP_LONGBRIDGE = os.environ.get("CHASSIS_MCP_LONGBRIDGE", "/root/longbridge-mcp/server.js")
NODE_BIN = os.environ.get("CHASSIS_NODE", "/usr/local/bin/node")

# 灰度开关:哪些 provider 走薄 loop(其余才会代理给 legacy 回滚地址)。
# BFF 发来的 provider 取值:""(默认=step) / custom:deepseek-ark / kimi-coding
LOOP_PROVIDERS = {
    p.strip() for p in os.environ.get(
        "CHASSIS_LOOP_PROVIDERS",
        "default,local-qwen,minimax",
    ).split(",") if p.strip()
}


def _first_env(*names: str) -> str:
    for name in names:
        value = os.environ.get(name, "").strip()
        if value:
            return value
    return ""


# provider 注册表:style 决定协议(openai=chat/completions,anthropic=v1/messages)
_KIMI = {
    "style": "anthropic",
    "base": os.environ.get("CHASSIS_KIMI_BASE", "https://api.kimi.com/coding"),
    "key": _first_env("KIMI_API_KEY", "KIMI_KEY"),
    "model": os.environ.get("CHASSIS_KIMI_MODEL", "kimi3"),
    "max_tokens": 8192,
}

# 本机 Qwen3.6-35B-A3B(LaunchAgent ai.mlx.server)。直连 mlx_lm.server 的 OpenAI 端点:
# 它是逐 token 真流式;而 8800/8801 那两层代理对 /v1/messages 只做"假流式"
# (先取完整响应再拆成 SSE 一次性吐出),会把首字时间从十几秒拖到全文生成完。
_LOCAL_QWEN = {
    "style": "openai",
    "base": os.environ.get("CHASSIS_LOCAL_BASE", "http://127.0.0.1:8799/v1"),
    "key": os.environ.get("CHASSIS_LOCAL_KEY", "local-mlx"),
    "model": os.environ.get(
        "CHASSIS_LOCAL_MODEL",
        "local-qwen",
    ),
    # 产品输出契约最长约 500-700 中文字；768 token 足够容纳结构字段和正文，
    # 同时阻止模型偶发扩写到数千字、把一次推演拖到 40-100 秒。
    "max_tokens": 768,
    # 关掉 thinking:开着时它要先思考几千 token 才输出正文,实测首字中位 21s、最差 55s
    # (kimi3 是 5.7s),而建联的推演骨架本来就靠 prompt 约束,不依赖模型自己的思考链。
    "extra_body": {"chat_template_kwargs": {"enable_thinking": False}},
}

PROVIDERS = {
    # 2026-07-27 起默认走本机 Qwen3.6(关 thinking)。30 题评估:排除既有故障的 stocks 类后
    # 24/24 通过,首字中位 0.5s、总耗时中位 20s,均优于 kimi3(5.7s / 34.1s)。
    # kimi-coding 保留为回退通道:本机模型服务挂掉时把 default 改回 dict(_KIMI) 即可。
    "default": dict(_LOCAL_QWEN),
    "local-qwen": dict(_LOCAL_QWEN),
    "kimi-coding": dict(_KIMI),
    # deepseek-ark 到期退役,BFF 已不再发;条目保留至月底删
    "custom:deepseek-ark": {
        "style": "anthropic",
        "base": os.environ.get("CHASSIS_ARK_BASE", "https://ark.cn-beijing.volces.com/api/coding"),
        "key": _first_env("DEEPSEEK_KEY"),
        "model": "deepseek-v4-pro",
        "max_tokens": 8192,
    },
}

TAVILY_KEY = _first_env("TAVILY_API_KEY")

PUBLIC_TIMEOUT_ERROR = "推演超时，请稍后重试。"
PUBLIC_ENGINE_ERROR = "推演引擎暂时不可用，请稍后重试。"
