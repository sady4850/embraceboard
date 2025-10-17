#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

export VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL:-http://localhost:3001}"
export VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED:-1}"
# Set Clerk publishable key explicitly for dev AuthShell
export VITE_CLERK_PUBLISHABLE_KEY="pk_test_ZXF1YWwtc3RpbmdyYXktOTAuY2xlcmsuYWNjb3VudHMuZGV2JA"

if [ -z "$VITE_CLERK_PUBLISHABLE_KEY" ]; then
  echo "⚠️  VITE_CLERK_PUBLISHABLE_KEY not set — AuthShell will be disabled."
fi

echo "🔄 Restarting EmbraceBoard stack..."

# Stop services (show output so we can see if it fails)
"$SCRIPT_DIR/canvas-stack-stop.sh"
sleep 1

# Clean logs
rm -f \
  "$SCRIPT_DIR/../logs/canvas-server.log" \
  "$SCRIPT_DIR/../logs/canvas-chat-dev.log" \
  "$SCRIPT_DIR/../logs/llm-service.log" || true

"$SCRIPT_DIR/canvas-stack-start.sh"
