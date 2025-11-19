#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$SCRIPT_DIR/../logs/mcp-server.pid"
LOG_FILE="$SCRIPT_DIR/../logs/mcp-server.log"

printf "mcp-server: "

if [[ ! -f "$PID_FILE" ]]; then
  echo "stopped"
  exit 0
fi

PID="$(cat "$PID_FILE")"
if ps -p "$PID" >/dev/null 2>&1; then
  echo "running (PID: $PID)"
  echo "  Log: $LOG_FILE"
else
  echo "stale PID file (no process $PID)"
fi
