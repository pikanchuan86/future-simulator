# longbridge MCP —— 长桥行情技能

把长桥 CLI 包成 Hermes 工具,agent 做选股/股票研究时调它拿**真实行情**(报价/估值/K线/财报),不编数字。

## 工具
- `stock_quote(symbols[])` —— 实时报价
- `stock_valuation(symbol)` —— 估值指标(PE/PB/市值/股息率)
- `stock_kline(symbol, period, count)` —— K 线(A股前复权)
- `stock_financials(symbol)` —— 财报

符号:美股 `TSLA.US`、A股 `600519.SH`、港股 `700.HK`。

## 鉴权机制(关键:不用 app_secret)
底层是 **longbridge CLI**(github.com/longbridge/longbridge-terminal),`auth login` **登录一次**,
OAuth token 存 `~/.longbridge/openapi/tokens/<client_id>`,之后所有命令自动复用。
- **token ≈14 天过期,refresh token ≈30 天**;CLI 会自动用 refresh 续;续不动就重跑 `longbridge auth login`(设备授权流,给个网址+码,浏览器确认)。
- token 是敏感凭证,**不进 git**,只在机器上。

## 北京机上怎么装的(可复现)
1. CLI(Linux 要 **musl 静态版**,glibc 版要 GLIBC_2.39 太新):
   `longbridge-terminal-linux-musl-amd64.tar.gz` → `/usr/local/bin/longbridge`
2. `longbridge auth login` 在箱子上跑一次,浏览器确认(**token 不能从别的机器拷——版本/client_id 会变,且可能设备绑定**)。
3. MCP 依赖:`cd /root/longbridge-mcp && npm i`
4. 注册:`~/.hermes/config.yaml` 的 `mcp_servers:` 加 `longbridge`(command=node, args=[server.js])。
5. 重启 `future-sim`。

## 建联侧
`route.ts` 判为选股 → 走 deepseek(会调工具)→ agent 用本 MCP 现拉数据。
老的 `lib/longbridge.ts`(node SDK + 静态 key 快照)已删。SOUL.md 有选股工具指引。
