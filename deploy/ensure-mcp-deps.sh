#!/bin/sh
set -eu

REPO="${REPO:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}"
NPM_BIN="${CHASSIS_NPM:-npm}"

ensure_deps() {
  dir="$1"
  marker="$REPO/$dir/node_modules/@modelcontextprotocol/sdk/package.json"
  if [ -f "$marker" ]; then
    return 0
  fi
  printf '%s\n' "[jianlian] MCP dependencies missing in $dir; installing from lockfile"
  (cd "$REPO/$dir" && "$NPM_BIN" ci --omit=dev --ignore-scripts)
}

ensure_deps "services/agent/mcp/ziwei"
ensure_deps "services/agent/mcp/longbridge"
