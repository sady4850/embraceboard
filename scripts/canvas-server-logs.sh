#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_FILE="$SCRIPT_DIR/../logs/canvas-server.log"

if [ ! -f "$LOG_FILE" ]; then
  echo "❌ Log file not found: $LOG_FILE"
  exit 1
fi

# Follow logs with -f flag, otherwise just cat
if [ "$1" = "-f" ] || [ "$1" = "--follow" ]; then
  echo "📝 Following logs (Ctrl+C to stop)..."
  tail -f "$LOG_FILE"
else
  echo "📝 Showing last 50 lines (use -f to follow)..."
  tail -n 50 "$LOG_FILE"
fi
