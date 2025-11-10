#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_API_DIR="$PROJECT_ROOT/src/app-api"
LOG_DIR="$PROJECT_ROOT/logs"

mkdir -p "$LOG_DIR"

echo "🚀 Starting app-api server..."

# Check if already running
if lsof -ti:8787 >/dev/null 2>&1; then
  echo "⚠️  app-api is already running on port 8787"
  echo "Run './scripts/app-api-stop.sh' to stop it first"
  exit 1
fi

# Start app-api in background
cd "$APP_API_DIR"

if ! command -v yarn >/dev/null 2>&1; then
  YARN_CMD="corepack yarn"
else
  YARN_CMD="yarn"
fi

nohup $YARN_CMD dev > "$LOG_DIR/app-api.log" 2>&1 &
APP_API_PID=$!

# Wait for server to be ready
echo "⏳ Waiting for app-api to be ready..."
for i in {1..30}; do
  if curl -s http://localhost:8787/health >/dev/null 2>&1; then
    echo "✅ app-api is running (PID: $APP_API_PID, port: 8787)"
    echo "$APP_API_PID" > "$LOG_DIR/app-api.pid"
    exit 0
  fi
  sleep 1
done

echo "❌ app-api failed to start within 30 seconds"
echo "Check logs at: $LOG_DIR/app-api.log"
exit 1
