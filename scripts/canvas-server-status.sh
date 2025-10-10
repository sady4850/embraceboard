#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"
PID_FILE="$SCRIPT_DIR/../logs/canvas-server.pid"

echo "Canvas Server Status:"
echo "===================="

if [ ! -f "$PID_FILE" ]; then
  echo "Status: ❌ Not running"
  exit 0
fi

PID=$(cat "$PID_FILE")

if ps -p "$PID" > /dev/null 2>&1; then
  echo "Status: ✅ Running"
  echo "PID: $PID"

  # Get process info
  if command -v ps &> /dev/null; then
    echo "Uptime: $(ps -p "$PID" -o etime= | tr -d ' ')"
    echo "Memory: $(ps -p "$PID" -o rss= | awk '{printf "%.1f MB", $1/1024}')"
    echo "CPU: $(ps -p "$PID" -o %cpu= | tr -d ' ')%"
  fi

  # Check if server is responding
  if command -v curl &> /dev/null; then
    echo ""
    echo "Checking health endpoint..."
    if curl -s http://localhost:3002/health > /dev/null 2>&1; then
      echo "Health: ✅ Responding"
    else
      echo "Health: ⚠️  Not responding"
    fi
  fi
else
  echo "Status: ❌ Not running (stale PID file)"
  rm "$PID_FILE"
fi
