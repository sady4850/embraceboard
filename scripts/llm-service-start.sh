#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SERVICE_DIR="$PROJECT_ROOT/src/llm-service"
LOG_DIR="$PROJECT_ROOT/logs"
PID_FILE="$LOG_DIR/llm-service.pid"
LOG_FILE="$LOG_DIR/llm-service.log"

mkdir -p "$LOG_DIR"

if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if kill -0 "$PID" >/dev/null 2>&1; then
    echo "⚠️  LLM service already running (PID: $PID)"
    exit 0
  else
    rm -f "$PID_FILE"
  fi
fi

cd "$SERVICE_DIR"
if [ ! -d node_modules ]; then
  echo "📦 Installing llm-service dependencies..."
  if command -v yarn >/dev/null 2>&1; then
    yarn install --ignore-engines
  else
    npm ci || npm install
  fi
fi

echo "📦 Building llm-service..."
if command -v yarn >/dev/null 2>&1; then
  yarn build
else
  npm run build
fi

echo "🚀 Starting llm-service..."
nohup node dist/server.js > "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
sleep 1
if kill -0 "$(cat "$PID_FILE")" >/dev/null 2>&1; then
  echo "✅ LLM service started (PID: $(cat "$PID_FILE"))"
  echo "   Port: ${PORT:-3001}"
  echo "   Logs: tail -f $LOG_FILE"
else
  echo "❌ Failed to start LLM service. Check logs: $LOG_FILE"
  rm -f "$PID_FILE"
  exit 1
fi
