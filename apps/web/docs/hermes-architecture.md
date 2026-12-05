# 建联运行时架构

## 当前数据流

```text
浏览器
  -> Cloudflare Tunnel
    -> Next.js :3000
      -> /api/chat (BFF)
        -> Chassis :8790 /runs
          -> DeepSeek Harness :8791 (SDK + JSON-RPC Runtime)
            -> 本机 Qwen :8799
            -> MCP: ziwei / longbridge / web
      -> Supabase: auth、用户会话、消息、命盘、复盘
```

DeepSeek Harness 是当前 Agent Loop 和工具调度内核。Chassis 是稳定的产品边界，负责把 Harness
事件转换成建联 NDJSON、补齐预测结果卡、限制并发并记录运行遥测。建联的 SOUL/persona 从
仓库 `services/agent/` 独立加载；`~/.hermes` 只复用密钥等本机配置，不再共享身份资产。它不启动
Hermes ACP、`session/new` 或旧的 8788 wrapper。

建联的 Harness 由 `site.jianlian.harness` 单独启动，监听本机 `127.0.0.1:8791`，并派生自己的
`dsh-jsonrpc-agent`。其他 DeepSeek Harness 网页端或桌面端即使使用同一台机器，也属于独立客户端/
Runtime；除非显式配置到建联的私有接口，否则不会共享建联进程、会话、SOUL 或 MCP 权限。它们可
以独立方式共同使用 `127.0.0.1:8799` 的本机 Qwen 模型服务。

## 一次问题的边界

`/api/chat` 只负责校验、裁剪、意图识别、模型选择和转发,不保存匿名用户的问题正文。
它向 Chassis 传递以下追踪字段:

- `requestId`: 一次模型运行的 ID。
- `sessionId`: 浏览器 tab 生命周期内的产品 session ID。
- `conversationId`: 登录用户在 Supabase 中的云端会话 ID。

Chassis 会把 `request_id`、`session_id` 和 `conversation_id` 写入本机运行日志。浏览器产品
事件另外记录 `anonymous_id`、`session_id` 和可选的 Supabase `user_id`,后台据此展示最近
session、漏斗和运行耗时。匿名访问者不写入用户邮箱或问题正文。

## 用户隔离

登录由 Supabase Auth 负责。`conversations`、`messages`、`user_charts` 和
`prediction_records` 都带 `user_id`,服务端按当前登录用户读写。产品事件表的 `user_id` 是
可选关联字段;匿名访问仍通过随机 `anonymous_id + session_id` 统计。

浏览器 session 不是 Harness 的持久会话。为避免把 BFF 已携带的对话历史重复写入模型上下文，
每次 `/runs` 使用独立 Harness session；连续对话和用户隔离仍由前端与 Supabase conversation 负责。

## 后台

`/admin` 读取 Supabase 与 Chassis 运行日志,提供:

- 注册用户、云端会话、消息、命盘和复盘计数。
- 7 日访问漏斗、首字/完成耗时、地图成功率。
- 最近浏览器 session:最后活动、随机 ID、关联用户、问题提交/完成数、模式和最后事件。
- 最近模型运行: request ID、session/conversation 关联、模型、工具调用、耗时和状态。

后台必须通过 `ADMIN_PASSWORD + ADMIN_SESSION_SECRET` 开启,并保持服务端 service role key 不
进入浏览器。

## 图片边界

本机 Hermes 图片/媒体代理已经退役。前端只渲染底盘或上游明确返回的 `https://`、`http://`
或 `data:image/` 地址,会忽略本地文件路径,防止死链接。预测图谱是可选增强,不是每次预测的
必需输出。

## 部署检查

本机启动脚本会先执行 `deploy/ensure-mcp-deps.sh`。只有在 MCP 的
`@modelcontextprotocol/sdk` 缺失时才根据 lockfile 执行 `npm ci --omit=dev --ignore-scripts`,
避免重启后因为依赖目录损坏导致选股或命盘全部失败。
