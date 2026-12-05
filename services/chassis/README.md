# 建联底盘(chassis)

DeepSeek Harness 的建联协议适配层(:8790)。

- 默认把运行交给 `services/harness`(:8791)，保留建联 NDJSON、鉴权、并发、日志和结果卡
- `CHASSIS_ENGINE=legacy-loop` 可在排障时临时切回原薄 loop
- 已退役:Hermes 引擎位、gpt-5.5、生图/媒体代理
- 事件协议与旧 wrapper 兼容(thinking/text/status/error/result/done + Bearer)

## 部署(北京机)

```bash
uv venv /opt/chassis/venv --python 3.11   # 或用现成 python3.11
/opt/chassis/venv/bin/pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
# systemd 单元见 deploy/jianlian-chassis.service
```

密钥和令牌可从 `~/.hermes` 读取；SOUL/personas 默认从本项目 `services/agent/` 独立加载,避免与其他 Hermes 实例发生身份污染。

## 回滚

无 Hermes 回退路径。若需临时停服务:`systemctl stop jianlian-chassis jianlian-harness`。

## 本地开发

```bash
HERMES_HOME=... CHASSIS_ENGINE=deepseek-harness DEEPSEEK_HARNESS_URL=http://127.0.0.1:8791 \
CHASSIS_SOUL=../agent/SOUL.md WRAPPER_PERSONA_DIR=../agent/personas \
HERMES_WRAPPER_TOKEN=dev CHASSIS_MCP_ZIWEI=../agent/mcp/ziwei/server.js \
CHASSIS_NODE=$(which node) python app.py
```

冒烟:

```bash
HERMES_HOME=/root/.hermes /opt/chassis/venv/bin/python smoke_test.py
```
