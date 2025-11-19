#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "⚠️  LLM service not running (no PID file)"
  exit 0
fi

PID=$(cat "$PID_FILE")
if ! kill -0 "$PID" >/dev/null 2>&1; then
  echo "⚠️  LLM service not running (stale PID file)"
  rm -f "$PID_FILE"
  exit 0
fi

echo "🛑 Stopping llm-service (PID: $PID)..."
kill "$PID"
for i in {1..10}; do
  if ! kill -0 "$PID" >/dev/null 2>&1; then
    echo "✅ Stopped"
    rm -f "$PID_FILE"
    exit 0
  fi
  sleep 1
done

echo "⚠️  Force killing..."
kill -9 "$PID" || true
rm -f "$PID_FILE"
echo "✅ Stopped"
