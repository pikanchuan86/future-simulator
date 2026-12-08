# 建联底盘 (services/chassis)

FastAPI 协议适配层（默认 `:8790`），将运行委派给 `services/harness`（`:8791`），负责鉴权、并发限制、运行日志、NDJSON 协议与结果卡后处理。

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
CHASSIS_ENGINE=deepseek-harness DEEPSEEK_HARNESS_URL=http://127.0.0.1:8791 python app.py
```
