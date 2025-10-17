#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/../logs"
DEV_SERVER_URL="http://localhost:5173"

mkdir -p "$LOG_DIR"

export VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL:-http://localhost:3001}"
export VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED:-1}"
# Set Clerk publishable key explicitly for dev AuthShell
export VITE_CLERK_PUBLISHABLE_KEY="pk_test_ZXF1YWwtc3RpbmdyYXktOTAuY2xlcmsuYWNjb3VudHMuZGV2JA"

if [ -z "$VITE_CLERK_PUBLISHABLE_KEY" ]; then
  echo "⚠️  VITE_CLERK_PUBLISHABLE_KEY not set — AuthShell will be disabled."
fi

echo "🚀 Starting EmbraceBoard stack (canvas-server + llm-service + dev frontend)..."

# Start Canvas Server
"$SCRIPT_DIR/canvas-server-start.sh"

# Start LLM service
echo "Starting llm-service..."
"$SCRIPT_DIR/llm-service-start.sh"

# Start Excalidraw dev server
"$SCRIPT_DIR/canvas-chat-dev-start.sh"

# Launch default browser pointing to dev server
if command -v open >/dev/null 2>&1; then
  echo "🌐 Opening $DEV_SERVER_URL in default browser..."
  open "$DEV_SERVER_URL"
else
  echo "⚠️  Could not open browser automatically. Please navigate to $DEV_SERVER_URL manually."
fi

echo "✅ EmbraceBoard stack started"
