#!/usr/bin/env bash
# box 自动同步:git pull → web 重建;SOUL/视角直接从项目目录加载;chassis 热更。
# 不碰 config.yaml(机器上的明文密钥)。Hermes(future-sim)已退役,不再重启。
set -uo pipefail
export PATH=/usr/local/bin:/usr/bin:/bin
LOG=/root/deploy.log
cd /root/jianlian || exit 0
before=$(git rev-parse HEAD 2>/dev/null || echo none)
git pull --ff-only origin main >>"$LOG" 2>&1 || { echo "$(date '+%F %T') pull 失败" >>"$LOG"; exit 0; }
after=$(git rev-parse HEAD)
[ "$before" = "$after" ] && exit 0
echo "$(date '+%F %T') 更新 ${before:0:7} -> ${after:0:7}" >>"$LOG"
changed=$(git diff --name-only "$before" "$after")
chassis_restart=0
harness_restart=0
if echo "$changed" | grep -q '^apps/web/'; then
  cd /root/jianlian/apps/web
  npm ci --registry https://registry.npmmirror.com --no-audit --no-fund >>"$LOG" 2>&1
  npx next build >>"$LOG" 2>&1 && systemctl restart jianlian-web
  echo "$(date '+%F %T') web 已重建+重启" >>"$LOG"
  cd /root/jianlian
fi
if echo "$changed" | grep -qE '^services/agent/(SOUL\.md|personas/)'; then
  chassis_restart=1
  harness_restart=1
  echo "$(date '+%F %T') SOUL/视角已更新(从项目目录独立加载)" >>"$LOG"
fi
if echo "$changed" | grep -qE '^services/chassis/|^deploy/jianlian-chassis\.service$'; then
  if [ -x /opt/chassis/venv/bin/python ]; then
    /opt/chassis/venv/bin/python -m py_compile services/chassis/app.py >>"$LOG" 2>&1 && chassis_restart=1
    if [ -f deploy/jianlian-chassis.service ]; then
      cp deploy/jianlian-chassis.service /etc/systemd/system/jianlian-chassis.service
      systemctl daemon-reload
    fi
    echo "$(date '+%F %T') chassis 代码已校验" >>"$LOG"
  else
    echo "$(date '+%F %T') chassis 有更新但 /opt/chassis/venv 未就绪,跳过" >>"$LOG"
  fi
fi
if echo "$changed" | grep -qE '^services/harness/|^deploy/jianlian-harness\.service$'; then
  cd /root/jianlian/services/harness
  npm ci --registry https://registry.npmmirror.com --no-audit --no-fund >>"$LOG" 2>&1
  cd /root/jianlian
  cp deploy/jianlian-harness.service /etc/systemd/system/jianlian-harness.service
  systemctl daemon-reload
  systemctl enable jianlian-harness >/dev/null 2>&1
  harness_restart=1
  chassis_restart=1
  echo "$(date '+%F %T') DeepSeek Harness 依赖已同步" >>"$LOG"
fi
if [ "$harness_restart" -eq 1 ]; then
  systemctl restart jianlian-harness
  echo "$(date '+%F %T') DeepSeek Harness 已重启" >>"$LOG"
fi
if [ "$chassis_restart" -eq 1 ]; then
  systemctl restart jianlian-chassis
  echo "$(date '+%F %T') chassis 已重启" >>"$LOG"
fi
