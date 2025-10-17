#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🛑 Stopping EmbraceBoard stack..."

# Stop frontend first to avoid reconnect storms
if [ -f "$SCRIPT_DIR/../logs/canvas-chat-dev.pid" ]; then
  "$SCRIPT_DIR/canvas-chat-dev-stop.sh" || true
fi

# Stop LLM service
if [ -f "$SCRIPT_DIR/../logs/llm-service.pid" ]; then
  "$SCRIPT_DIR/llm-service-stop.sh" || true
fi

if [ -f "$SCRIPT_DIR/../logs/canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh" || true
fi

echo "✅ EmbraceBoard stack stopped"
