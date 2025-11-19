#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Load llm-service .env if present
if [ -f "$SCRIPT_DIR/../src/llm-service/.env" ]; then
  set -a
  source "$SCRIPT_DIR/../src/llm-service/.env"
  set +a
fi

echo "🛑 Stopping EmbraceBoard stack..."

# Stop frontend first to avoid reconnect storms
if [ -f "$SCRIPT_DIR/../logs/canvas-chat-dev.pid" ]; then
  "$SCRIPT_DIR/canvas-chat-dev-stop.sh" || true
fi

# Stop LLM service
if [ -f "$SCRIPT_DIR/../logs/llm-service.pid" ]; then
  "$SCRIPT_DIR/llm-service-stop.sh" || true
fi

# Stop MCP server if running
if [ -f "$SCRIPT_DIR/../logs/mcp-server.pid" ]; then
  "$SCRIPT_DIR/mcp-server-stop.sh" || true
fi

# Stop App API (always try, not just if PID file exists)
"$SCRIPT_DIR/app-api-stop.sh" || true

if [ -f "$SCRIPT_DIR/../logs/canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh" || true
fi

echo "✅ EmbraceBoard stack stopped"
