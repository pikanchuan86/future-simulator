#!/usr/bin/env bash
# 建联 monorepo 北京机部署(原生 systemd,不用容器)
# 在北京机上、仓库 checkout 目录里运行。web 与 agent 独立,改 web 不动 Hermes。
# ⚠️ 骨架版:实际路径/服务名在 #12 部署步骤最终确认后固化。
set -euo pipefail

REPO_DIR="${REPO_DIR:-/root/jianlian}"
HERMES_HOME="${HERMES_HOME:-/root/.hermes}"

cd "$REPO_DIR"
echo "[1/4] 拉取最新代码"
git pull --ff-only

echo "[2/4] 同步 agent 定制层 → 运行时位置(不碰 Hermes 内核)"
cp services/agent/config.yaml   "$HERMES_HOME/config.yaml"
cp services/agent/SOUL.md       "$HERMES_HOME/SOUL.md"
cp -r services/agent/personas/. "$HERMES_HOME/personas/"
cp services/agent/wrapper.py    /root/future-sim-wrapper.py
rsync -a --exclude node_modules services/agent/mcp/ziwei/ /root/ziwei-mcp/
rsync -a --exclude node_modules services/agent/mcp/longbridge/ /root/longbridge-mcp/
# MCP 依赖(仅缺失时装)
[ -d /root/ziwei-mcp/node_modules ] || (cd /root/ziwei-mcp && npm ci --omit=dev)
[ -d /root/longbridge-mcp/node_modules ] || (cd /root/longbridge-mcp && npm install --omit=dev)

echo "[3/4] 构建 web(仅 web,Hermes 不重启)"
cd "$REPO_DIR/apps/web"
npm ci
npm run build

echo "[4/4] 重启服务"
systemctl restart jianlian-web    # web:next start
systemctl restart future-sim      # agent:wrapper(仅当 agent 定制层有改动)
echo "完成。web=127.0.0.1:3000  agent=127.0.0.1:8788"
