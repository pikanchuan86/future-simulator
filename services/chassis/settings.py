"""Chassis 配置: 全部走环境变量, 可选从 ~/.hermes/.env 补齐未设置的键。"""

import os
from pathlib import Path

HERMES_HOME = Path(os.environ.get("HERMES_HOME", Path.home() / ".hermes")).expanduser()
PROJECT_ROOT = Path(__file__).resolve().parents[2]
AGENT_DIR = PROJECT_ROOT / "services" / "agent"


def _load_env_file(path: Path) -> None:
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
DIRECT_LLM_BASE = os.environ.get("CHASSIS_DIRECT_LLM_BASE", os.environ.get("CHASSIS_LOCAL_BASE", "")).strip().rstrip("/")
DIRECT_LLM_MODEL = os.environ.get("CHASSIS_DIRECT_LLM_MODEL", os.environ.get("CHASSIS_LOCAL_MODEL", HARNESS_MODEL)).strip()
DIRECT_LLM_KEY = os.environ.get("CHASSIS_DIRECT_LLM_KEY", "local-omlx").strip()
HARNESS_SERVICE_TIER = os.environ.get("HARNESS_SERVICE_TIER", "")
TOKEN = os.environ.get("HERMES_WRAPPER_TOKEN", "").strip()
if not TOKEN:
    token_path = Path(os.environ.get("WRAPPER_TOKEN_FILE", HERMES_HOME / "wrapper.token"))
    if token_path.is_file():
        TOKEN = token_path.read_text(encoding="utf-8").strip()

SOUL_PATH = Path(os.environ.get("CHASSIS_SOUL", AGENT_DIR / "SOUL.md"))
PERSONA_DIR = Path(os.environ.get("WRAPPER_PERSONA_DIR", AGENT_DIR / "personas"))
RUN_LOG_PATH = Path(os.environ.get("WRAPPER_RUN_LOG", HERMES_HOME / "logs/jianlian-runs.jsonl")).expanduser()
EVENT_LOG_PATH = Path(os.environ.get("WRAPPER_EVENT_LOG", HERMES_HOME / "logs/jianlian-events.jsonl")).expanduser()

MAX_SECONDS = max(45, int(os.environ.get("CHASSIS_MAX_SECONDS", os.environ.get("WRAPPER_MAX_SECONDS", "150"))))
MAX_CONCURRENT_RUNS = int(os.environ.get("CHASSIS_MAX_RUNS", "8"))
PROXY_URL = os.environ.get("CHASSIS_PROXY_URL", os.environ.get("WRAPPER_PROXY_URL", ""))
LOOP_PROVIDERS = {
    p.strip() for p in os.environ.get("CHASSIS_LOOP_PROVIDERS", "default,local-qwen").split(",") if p.strip()
}
TAVILY_KEY = os.environ.get("TAVILY_API_KEY", "").strip()

PUBLIC_TIMEOUT_ERROR = "推演超时，请稍后重试。"
PUBLIC_ENGINE_ERROR = "推演引擎暂时不可用，请稍后重试。"
