#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHAT_APP_DIR="$SCRIPT_DIR/../src/frontend/canvas-chat/excalidraw-app"
PID_FILE="$SCRIPT_DIR/../logs/canvas-chat-dev.pid"
LOG_FILE="$SCRIPT_DIR/../logs/canvas-chat-dev.log"

# Ensure logs directory exists
mkdir -p "$SCRIPT_DIR/../logs"

cd "$CHAT_APP_DIR"

# Check if dev server already running
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if ps -p "$PID" > /dev/null 2>&1; then
    echo "❌ Canvas Chat dev server is already running (PID: $PID)"
    exit 1
  else
    echo "⚠️  Removing stale PID file"
    rm "$PID_FILE"
  fi
fi

# Install dependencies if node_modules missing
if [ ! -d "node_modules" ]; then
  echo "📦 Installing dependencies..."
  if command -v yarn >/dev/null 2>&1; then
    yarn install --ignore-engines
  else
    corepack yarn install --ignore-engines
  fi
fi

echo "🚀 Starting Canvas Chat dev server on port 5173..."
echo "   VITE_CANVAS_AUTH_ENABLED=${VITE_CANVAS_AUTH_ENABLED}"
echo "   VITE_CLERK_PUBLISHABLE_KEY=${VITE_CLERK_PUBLISHABLE_KEY:+[set]}"
echo "   VITE_LLM_SERVICE_URL=${VITE_LLM_SERVICE_URL}"
echo "   VITE_APP_API_URL=${VITE_APP_API_URL}"
echo "   VITE_SESSION_ENDPOINT=${VITE_SESSION_ENDPOINT}"
echo "   VITE_AUTH_SERVICE_URL=${VITE_AUTH_SERVICE_URL:-<unset>}"
echo "   VITE_APP_PLUS_APP=${VITE_APP_PLUS_APP:-<unset>}"
# Disable auto-open since the script handles it
if command -v yarn >/dev/null 2>&1; then
  nohup env \
    VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED}" \
    VITE_CLERK_PUBLISHABLE_KEY="${VITE_CLERK_PUBLISHABLE_KEY}" \
    VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL}" \
    VITE_APP_API_URL="${VITE_APP_API_URL}" \
    VITE_SESSION_ENDPOINT="${VITE_SESSION_ENDPOINT}" \
    VITE_AUTH_SERVICE_URL="${VITE_AUTH_SERVICE_URL}" \
    VITE_APP_PLUS_APP="${VITE_APP_PLUS_APP}" \
    yarn vite --host --port 5173 --no-open > "$LOG_FILE" 2>&1 &
else
  nohup env \
    VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED}" \
    VITE_CLERK_PUBLISHABLE_KEY="${VITE_CLERK_PUBLISHABLE_KEY}" \
    VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL}" \
    VITE_APP_API_URL="${VITE_APP_API_URL}" \
    VITE_SESSION_ENDPOINT="${VITE_SESSION_ENDPOINT}" \
    VITE_AUTH_SERVICE_URL="${VITE_AUTH_SERVICE_URL}" \
    VITE_APP_PLUS_APP="${VITE_APP_PLUS_APP}" \
    corepack yarn vite --host --port 5173 --no-open > "$LOG_FILE" 2>&1 &
fi
PID=$!
echo $PID > "$PID_FILE"

sleep 2
if ps -p "$PID" > /dev/null 2>&1; then
  echo "✅ Canvas Chat dev server started successfully (PID: $PID)"
  echo "📝 Logs: $LOG_FILE"
else
  echo "❌ Canvas Chat dev server failed to start. Check logs: $LOG_FILE"
  rm -f "$PID_FILE"
  exit 1
fi
