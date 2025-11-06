#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"

echo "🛑 Stopping app-api server..."

# Kill any processes on port 8787 first (most reliable)
if lsof -ti:8787 >/dev/null 2>&1; then
  PID=$(lsof -ti:8787)
  echo "Stopping app-api (PID: $PID) on port 8787..."
  kill "$PID" 2>/dev/null || kill -9 "$PID" 2>/dev/null || true
  sleep 1

  # Force kill if still running
  if lsof -ti:8787 >/dev/null 2>&1; then
    lsof -ti:8787 | xargs kill -9 2>/dev/null || true
    echo "✅ Force killed app-api"
  else
    echo "✅ Stopped app-api"
  fi
fi

# Clean up PID file
rm -f "$LOG_DIR/app-api.pid"

echo "✅ app-api stopped"
