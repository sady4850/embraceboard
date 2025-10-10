#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/../logs"
DEV_SERVER_URL="http://localhost:5173"

mkdir -p "$LOG_DIR"

echo "🚀 Starting Canvas stack (server + dev frontend)..."

# Start Canvas Server
"$SCRIPT_DIR/canvas-server-start.sh"

# Start Excalidraw dev server
"$SCRIPT_DIR/canvas-chat-dev-start.sh"

# Launch default browser pointing to dev server
if command -v open >/dev/null 2>&1; then
  echo "🌐 Opening $DEV_SERVER_URL in default browser..."
  open "$DEV_SERVER_URL"
else
  echo "⚠️  Could not open browser automatically. Please navigate to $DEV_SERVER_URL manually."
fi

echo "✅ Canvas stack started"

