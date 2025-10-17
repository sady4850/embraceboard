#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"

echo "LLM Service Status"
echo "=================="

if [ ! -f "$PID_FILE" ]; then
  echo "Status: ❌ Not running"
  exit 1
fi

PID=$(cat "$PID_FILE")
if ! ps -p "$PID" >/dev/null 2>&1; then
  echo "Status: ❌ Not running (stale PID file)"
  rm -f "$PID_FILE"
  exit 1
fi

UPTIME=$(ps -o etime= -p "$PID" | tr -d ' ')
MEM=$(ps -o rss= -p "$PID" | awk '{printf "%.1f MB", $1/1024}')

echo "Status: ✅ Running"
echo "PID: $PID"
echo "Uptime: $UPTIME"
echo "Memory: $MEM"
echo "Port: ${PORT:-3001}"
echo "Logs: $LOG_DIR/llm-service.log"

