#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🛑 Stopping Canvas stack..."

# Stop frontend first to avoid reconnect storms
if [ -f "$SCRIPT_DIR/../src/canvas-chat/excalidraw-app/.canvas-chat-dev.pid" ]; then
  "$SCRIPT_DIR/canvas-chat-dev-stop.sh" || true
fi

if [ -f "$SCRIPT_DIR/../src/canvas-server/.canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh" || true
fi

echo "✅ Canvas stack stopped"

