# 建联 · 未来模拟器 (Future Simulator)

把开放式的未来问题转化为**可追踪、可复盘的多路径推演**——包含结论卡（核心判断、可信度、时间尺度、演化路径）、联网核验来源、观察信号与失效条件，也支持日常问答与多视角思考框架。

> An AI-powered future simulation & forecasting workspace built with Next.js 16, FastAPI Chassis, and DeepSeek Harness SDK. Turns open-ended future questions into structured multi-path scenarios with grounded web citations and reviewable prediction records.

## 核心特性

- **双模式自适应分流**：自动区分普通问答与未来推演（支持规则引擎与可选 Jev 路由分类器），连续追问自动继承研究主题。
- **有据可查的来源白名单**：未来推演前置联网检索（Tavily），结果卡与报告正文共用严格来源校验，未核验链接自动降级为不可点击文本并标注，防止模型编造引用。
- **结构化推演与复盘闭环**：统一输出结论卡（headline / 可信度 / 时间尺度 / 多路径）与短推演正文，支持本地/云端会话历史、失败重试队列（outbox）与到期复盘记录。
- **安全与隔离设计**：
  - 检索与抓取前自动拦截疑似凭证/密钥与重定向泄漏；
  - 每请求独立 Harness 运行时子进程，支持即时取消与失败流撤回（`text_replace`）；
  - 可选叠加多套思考框架（`services/agent/personas/`），同时严格约束助手身份边界。

## 项目结构

```text
.
├── apps/web/              Next.js 16 (App Router) + React 19 + TypeScript + Tailwind v4 前端与 BFF
├── services/chassis/      Python FastAPI 底盘：协议适配、联网检索、来源校验、结果卡与运行日志
├── services/harness/      Node.js DeepSeek Harness SDK 运行桥接、流式撤回与上游观测代理
├── services/agent/        SOUL.md 核心指令、思考框架 (personas/) 与只读 MCP 工具
├── deploy/                部署脚本示例与 Cloudflare 隧道健康监控
├── evals/                 意图分流与推演质量评估脚本
└── .env.example           环境变量模板
```

## 快速开始

### 前置依赖
- Node.js `>= 22.19`
- Python `>= 3.11`
- 任意 OpenAI 兼容的模型端点（本地推理或云端网关均可），配置在 `HARNESS_MODEL_BASE` / `HARNESS_MODEL`
- 可选：`TAVILY_API_KEY`（联网检索）、Supabase（登录与云端同步）

### 1. 配置环境变量

```bash
cp .env.example .env
cp .env.example apps/web/.env.local
```

按需填写 `HERMES_TOKEN`（Web BFF 与 Chassis 之间的共享鉴权密钥）、`HARNESS_MODEL_BASE`、`HARNESS_MODEL`、`TAVILY_API_KEY` 以及可选的 Supabase 配置。

### 2. 启动三个服务

```bash
# 终端 1：DeepSeek Harness 内核 (:8791)
cd services/harness
npm ci
npm start

# 终端 2：Chassis 底盘 (:8790)
cd services/chassis
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py

# 终端 3：Next.js Web (:3000)
cd apps/web
npm ci
npm run dev
```

打开 `http://127.0.0.1:3000` 即可使用（匿名模式下会话与复盘记录保存在浏览器本地，无需配置 Supabase 也能运行）。

## 运行测试

```bash
# Web 单元测试
cd apps/web && TSX_DISABLE_CACHE=1 npm test

# Harness 单元测试与隔离配置校验
cd services/harness && node --test *.test.mjs

# Chassis 单元测试（离线，不发起外网请求）
cd services/chassis
HERMES_WRAPPER_TOKEN=offline-test TAVILY_API_KEY=offline-test python3 -m unittest discover -p 'test_*.py'

# 隧道监控单元测试
cd deploy && python3 -m unittest discover -p 'test_*.py'
```

## License

[MIT](./LICENSE)
