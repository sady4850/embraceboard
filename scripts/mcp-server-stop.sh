#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PID_FILE="$ROOT_DIR/logs/mcp-server.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "No MCP server pid file found at $PID_FILE"
  exit 0
fi

PID=$(cat "$PID_FILE")
if kill -0 "$PID" 2>/dev/null; then
  echo "Stopping MCP server (pid $PID)..."
  kill "$PID"
  rm -f "$PID_FILE"
  echo "Stopped."
else
  echo "Process $PID not running; cleaning up pid file."
  rm -f "$PID_FILE"
fi
