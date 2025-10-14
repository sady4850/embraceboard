#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHAT_APP_DIR="$SCRIPT_DIR/../src/frontend/canvas-chat/excalidraw-app"
PID_FILE="$SCRIPT_DIR/../logs/canvas-chat-dev.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "❌ Canvas Chat dev server is not running (no PID file found)"
  exit 1
fi

PID=$(cat "$PID_FILE")

if ! ps -p "$PID" > /dev/null 2>&1; then
  echo "⚠️  Process $PID is not running. Removing stale PID file."
  rm "$PID_FILE"
  exit 0
fi

echo "🛑 Stopping Canvas Chat dev server (PID: $PID)..."
kill -TERM "$PID"

for i in {1..10}; do
  if ! ps -p "$PID" > /dev/null 2>&1; then
    echo "✅ Canvas Chat dev server stopped successfully"
    rm "$PID_FILE"
    exit 0
  fi
  sleep 1
done

echo "⚠️  Forcing shutdown..."
kill -KILL "$PID" 2>/dev/null || true
rm -f "$PID_FILE"
echo "✅ Canvas Chat dev server stopped (forced)"
