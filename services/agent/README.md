# services/agent —— 建联的内容资产层

Hermes 引擎已于 2026-07-17 退役(评估过闸后由 `services/chassis` 底盘接管)。
这里只保留**引擎无关的内容资产**,Harness 和 Chassis 直接从项目目录读取,不与机器上其他 Hermes 实例共用身份文件:

| 目录/文件 | 作用 | 北京机运行时位置 |
|---|---|---|
| `SOUL.md` | 推演 IP 单一真源(底盘作为 system 提示加载) | `/root/jianlian/services/agent/SOUL.md` |
| `personas/*.md` | 9 个大咖视角(按 persona 参数叠加) | `/root/jianlian/services/agent/personas/` |
| `mcp/ziwei/` | 紫微排盘 MCP(node;node_modules 部署时装) | `/root/ziwei-mcp/` |
| `mcp/longbridge/` | 长桥行情 MCP(依赖机器上已 `longbridge auth login`) | `/root/longbridge-mcp/` |

## 已移除(git 历史可寻)

- `hermes/` vendored 内核(47 万行,NousResearch/hermes-agent v0.16.0)
- `wrapper.py` / `test_wrapper.py`(ACP 桥,由 chassis 全面替代)
- `config.yaml`(Hermes 专用配置;底盘的模型配置在 `services/chassis/settings.py` + env)

北京机上的回滚件(`/root/future-sim-wrapper.py`、`/root/hermes-test`、future-sim unit)
保留至底盘稳定观察期结束后清理。
