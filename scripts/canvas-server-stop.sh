#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$SCRIPT_DIR/../logs/canvas-server.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "❌ Canvas Server is not running (no PID file found)"
  exit 1
fi

PID=$(cat "$PID_FILE")

if ! kill -0 "$PID" > /dev/null 2>&1; then
  echo "⚠️  Process $PID is not running. Removing stale PID file."
  rm "$PID_FILE"
  exit 0
fi

echo "🛑 Stopping Canvas Server (PID: $PID)..."
kill -TERM "$PID"

# Wait for graceful shutdown (max 10 seconds)
for i in {1..10}; do
  if ! kill -0 "$PID" > /dev/null 2>&1; then
    echo "✅ Canvas Server stopped successfully"
    rm "$PID_FILE"
    exit 0
  fi
  sleep 1
done

# Force kill if still running
echo "⚠️  Forcing shutdown..."
kill -KILL "$PID" 2>/dev/null || true
rm "$PID_FILE"
echo "✅ Canvas Server stopped (forced)"
