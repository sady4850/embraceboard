#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$SCRIPT_DIR/../logs/canvas-server.pid"
LOG_FILE="$SCRIPT_DIR/../logs/canvas-server.log"

# Ensure logs directory exists
mkdir -p "$SCRIPT_DIR/../logs"

cd "$CANVAS_SERVER_DIR"

# Check if already running
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if ps -p "$PID" > /dev/null 2>&1; then
    echo "❌ Canvas Server is already running (PID: $PID)"
    exit 1
  else
    echo "⚠️  Removing stale PID file"
    rm "$PID_FILE"
  fi
fi

# Build and start
echo "🔨 Building Canvas Server..."
if command -v yarn >/dev/null 2>&1; then
  yarn build
else
  corepack yarn build
fi

echo "🚀 Starting Canvas Server..."
nohup node dist/server.js > "$LOG_FILE" 2>&1 &
PID=$!
echo $PID > "$PID_FILE"

# Wait a moment and check if still running
sleep 2
if ps -p "$PID" > /dev/null 2>&1; then
  echo "✅ Canvas Server started successfully (PID: $PID)"
  echo "📝 Logs: $LOG_FILE"
else
  echo "❌ Canvas Server failed to start. Check logs: $LOG_FILE"
  rm "$PID_FILE"
  exit 1
fi
