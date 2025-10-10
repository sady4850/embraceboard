#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting Canvas Chat dev server..."

PID_FILE="$SCRIPT_DIR/../logs/canvas-chat-dev.pid"

if [ -f "$PID_FILE" ]; then
  "$SCRIPT_DIR/canvas-chat-dev-stop.sh"
  sleep 1
fi

"$SCRIPT_DIR/canvas-chat-dev-start.sh"

