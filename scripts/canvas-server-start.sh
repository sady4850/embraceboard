#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
LOG_DIR="$SCRIPT_DIR/../logs"
PID_FILE="$LOG_DIR/canvas-server.pid"
LOG_FILE="$LOG_DIR/canvas-server.log"

# Ensure logs directory exists
mkdir -p "$LOG_DIR"

cd "$CANVAS_SERVER_DIR"

# Check if already running
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE")
  if kill -0 "$PID" > /dev/null 2>&1; then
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
(
  export CANVAS_SERVER_STARTING=1
  nohup node dist/server.js > "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"
)

# Wait a moment
sleep 2
PID="$(cat "$PID_FILE")"
if kill -0 "$PID" > /dev/null 2>&1; then
  echo "✅ Canvas Server started successfully (PID: $PID)"
  echo "📝 Logs: $LOG_FILE"
  exit 0
fi

echo "⚠️  Canvas Server did not start cleanly. Checking for existing listener on port 3002..."

PORT_OWNER=""
if command -v lsof >/dev/null 2>&1; then
  PORT_OWNER="$(lsof -iTCP:3002 -sTCP:LISTEN -Fp 2>/dev/null | head -n1 | cut -c2-)"
fi

if [[ -n "$PORT_OWNER" ]]; then
  if [[ "$PORT_OWNER" == "$PID" ]]; then
    echo "❌ Canvas Server started but exited immediately. See logs: $LOG_FILE"
    rm -f "$PID_FILE"
    exit 1
  fi

  echo "⚠️  Port 3002 already in use by PID $PORT_OWNER. Attempting to stop that process..."
  if kill "$PORT_OWNER" >/dev/null 2>&1; then
    sleep 1
    echo "  ✅ Killed process $PORT_OWNER. Restarting Canvas Server..."
    nohup node dist/server.js >> "$LOG_FILE" 2>&1 &
    PID=$!
    echo $PID > "$PID_FILE"
    sleep 2
    if kill -0 "$PID" >/dev/null 2>&1; then
      echo "✅ Canvas Server started successfully (PID: $PID)"
      echo "📝 Logs: $LOG_FILE"
      exit 0
    fi
  else
    echo "❌ Failed to stop process $PORT_OWNER automatically."
    echo "   Please stop it manually or free port 3002 before retrying."
    rm -f "$PID_FILE"
    exit 1
  fi
elif [[ -n "${ALLOW_ALT_CANVAS_SERVER_PORT:-}" ]]; then
  ALT_PORT="${CANVAS_SERVER_PORT:-3002}"
  while true; do
    ALT_PORT=$((ALT_PORT + 1))
    if ! lsof -iTCP:$ALT_PORT -sTCP:LISTEN >/dev/null 2>&1; then
      break
    fi
  done
  echo "⚠️  Using alternate port $ALT_PORT (set CANVAS_SERVER_PORT to override)."
  export CANVAS_SERVER_PORT="$ALT_PORT"
  nohup node dist/server.js >> "$LOG_FILE" 2>&1 &
  PID=$!
  echo $PID > "$PID_FILE"
  sleep 2
  if kill -0 "$PID" >/dev/null 2>&1; then
    echo "✅ Canvas Server started on port $ALT_PORT (PID: $PID)"
    echo "📝 Logs: $LOG_FILE"
    exit 0
  fi
fi

echo "❌ Canvas Server failed to start. Check logs: $LOG_FILE"
rm -f "$PID_FILE"
exit 1
