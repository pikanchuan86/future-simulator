# 未来模拟器 (`apps/web`)

Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4 前端与 BFF。

## 技术概览

- **协议**：流式 NDJSON（`intent` / `status` / `text` / `text_replace` / `result` / `done` / `error`），对接 `services/chassis`（默认 `http://127.0.0.1:8790`）。
- **分流**：默认规则分流，可选开启 Jev 分类器（超时或低置信度自动回退规则）。
- **存储**：匿名模式使用浏览器 `localStorage`（含写入失败内存保底）；登录模式可选接入 Supabase，支持幂等重试队列与显式导入。
- **来源安全**：流式阶段暂不激活预测正文来源链接，终态与存档均按后端检索白名单过滤。

## 本地运行

1. 将根目录 `.env.example` 复制为 `apps/web/.env.local`，至少填写 `HERMES_URL`、`HERMES_TOKEN`、`HERMES_PROTOCOL=v2`。
2. `npm ci && npm run dev`
3. 运行测试：`TSX_DISABLE_CACHE=1 npm test`

完整架构与后端启动方式见根目录 [`README.md`](../../README.md)。
