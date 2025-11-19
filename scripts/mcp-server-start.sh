#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

cd "$ROOT_DIR/src/mcp-server"

MCP_HTTP_PORT=${MCP_HTTP_PORT:-4000}
ROOM_ID=${ROOM_ID:-""}

LOG_DIR="$ROOT_DIR/logs"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/mcp-server.log"

if [[ -z "$ROOM_ID" ]]; then
  echo "Starting MCP server on port $MCP_HTTP_PORT (room provided via X-Room-Id)"
else
  echo "Starting MCP server on port $MCP_HTTP_PORT for room $ROOM_ID..."
fi
nohup node dist/index.js ${ROOM_ID:+--room-id "$ROOM_ID"} \
  > "$LOG_FILE" 2>&1 < /dev/null &
echo $! > "$LOG_DIR/mcp-server.pid"
echo "MCP server started (pid $(cat "$LOG_DIR/mcp-server.pid")), logs: $LOG_FILE"
