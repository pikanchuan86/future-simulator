# 建联 DeepSeek Harness 内核

DeepSeek Harness `0.1.1-rc.2` 的产品化运行组合，监听 `127.0.0.1:8791`。

- `bridge.mjs`: HTTP/NDJSON 到官方 TypeScript SDK/JSON-RPC Runtime 的适配层。
- `cordis-sdk.yml`: 模型、会话和只读 Web MCP 组合。
- 只开放 Web 只读 MCP；禁用 Bash、文件编辑、PTY、工作目录等高权限工具。
- 模型继续使用 `HARNESS_MODEL_BASE` 指向的本机 OpenAI 兼容端点。

Chassis `:8790` 仍是唯一面向 BFF 的入口，负责鉴权、并发、运行日志、建联事件协议和预测卡片后处理。

```bash
npm ci
HARNESS_MODEL_BASE=http://127.0.0.1:8799/v1 \
HARNESS_MODEL='<模型端点 /models 返回的 id>' \
HERMES_HOME=~/.hermes npm start
```

SOUL 默认读取项目内 `services/agent/SOUL.md`,不会读取或覆盖 `~/.hermes/SOUL.md`。可用 `CHASSIS_SOUL` 显式覆盖。

健康检查：`curl http://127.0.0.1:8791/health`。
