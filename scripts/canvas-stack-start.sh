#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_DIR="$SCRIPT_DIR/../logs"
DEV_SERVER_URL="http://localhost:5173"

# Load llm-service .env if present
if [ -f "$SCRIPT_DIR/../src/llm-service/.env" ]; then
  set -a
  source "$SCRIPT_DIR/../src/llm-service/.env"
  set +a
fi

DEFAULT_PUBLIC_URL=""
PUBLIC_URL="${DEV_PUBLIC_URL:-${DEFAULT_PUBLIC_URL}}"

trim_trailing_slash() {
  local value="$1"
  if [[ -n "$value" ]]; then
    # shellcheck disable=SC2001
    value="$(echo "$value" | sed 's:/*$::')"
  fi
  echo "$value"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --public-url)
      if [[ -z "${2:-}" ]]; then
        echo "❌ Missing value for --public-url" >&2
        exit 1
      fi
      PUBLIC_URL="$2"
      shift 2
      ;;
    *)
      echo "❌ Unknown argument: $1" >&2
      echo "Usage: $0 [--public-url https://your-tunnel.example]" >&2
      exit 1
      ;;
  esac
done

PUBLIC_URL="$(trim_trailing_slash "$PUBLIC_URL")"

DEFAULT_FRONTEND_URL="http://localhost:5173"

build_cors_origins() {
  local origins=("$DEFAULT_FRONTEND_URL")
  local cors
  if [[ -n "$PUBLIC_URL" ]]; then
    origins+=("$PUBLIC_URL")
  fi

  cors="${origins[0]}"
  for origin in "${origins[@]:1}"; do
    if [[ "$cors" != *"$origin"* ]]; then
      cors+=",$origin"
    fi
  done
  echo "$cors"
}

export FRONTEND_URLS="${FRONTEND_URLS:-$(build_cors_origins)}"

if [[ -n "$PUBLIC_URL" ]]; then
  export FRONTEND_URL="$PUBLIC_URL"
  export CHECKOUT_SUCCESS_URL="${PUBLIC_URL}/pricing?subscribed=true"
  export CHECKOUT_CANCEL_URL="${PUBLIC_URL}/pricing?checkout=cancelled"
  export VITE_APP_PLUS_APP="$PUBLIC_URL"
  export VITE_AUTH_SERVICE_URL="$PUBLIC_URL"
fi

mkdir -p "$LOG_DIR"

LLM_SERVICE_PORT="${PORT:-3001}"
CANVAS_SERVER_PORT="${CANVAS_SERVER_PORT:-3002}"
APP_API_PORT="${APP_API_PORT:-8787}"

# Clear any globally exported PORT (e.g., from sourced llm-service env) so each service
# can receive its intended port without leakage.
unset PORT

export VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL:-http://localhost:${LLM_SERVICE_PORT}}"
export VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED:-1}"
export VITE_APP_API_URL="${VITE_APP_API_URL:-http://localhost:8787}"
export VITE_SESSION_ENDPOINT="${VITE_SESSION_ENDPOINT:-/api/session}"
# Set Clerk publishable key explicitly for dev AuthShell
export VITE_CLERK_PUBLISHABLE_KEY="pk_test_ZXF1YWwtc3RpbmdyYXktOTAuY2xlcmsuYWNjb3VudHMuZGV2JA"

# Defaults for MCP server to reach llm-service internal API
export LLM_INTERNAL_BASE_URL="${LLM_INTERNAL_BASE_URL:-http://localhost:${LLM_SERVICE_PORT}}"
export LLM_INTERNAL_TOKEN="${LLM_INTERNAL_TOKEN:-${INTERNAL_API_TOKEN:-}}"

if [ -z "$VITE_CLERK_PUBLISHABLE_KEY" ]; then
  echo "⚠️  VITE_CLERK_PUBLISHABLE_KEY not set — AuthShell will be disabled."
fi

echo "🚀 Starting EmbraceBoard stack (canvas-server + llm-service + app-api + dev frontend)..."
echo "   FRONTEND_URLS=${FRONTEND_URLS}"
if [[ -n "$PUBLIC_URL" ]]; then
echo "   Public tunnel: $PUBLIC_URL"
fi
echo "   CHECKOUT_SUCCESS_URL=${CHECKOUT_SUCCESS_URL}"
echo "   CHECKOUT_CANCEL_URL=${CHECKOUT_CANCEL_URL}"
echo "   CANVAS_SERVER_PORT=${CANVAS_SERVER_PORT}"
echo "   LLM_SERVICE_PORT=${LLM_SERVICE_PORT}"
echo "   APP_API_PORT=${APP_API_PORT}"

# Start Canvas Server
PORT="$CANVAS_SERVER_PORT" "$SCRIPT_DIR/canvas-server-start.sh"

# Start LLM service
echo "Starting llm-service..."
PORT="$LLM_SERVICE_PORT" "$SCRIPT_DIR/llm-service-start.sh"

# Start MCP server (optional; requires MCP_HTTP_PORT; ROOM_ID optional)
if [[ -n "${MCP_HTTP_PORT:-}" ]]; then
  if [[ -n "${ROOM_ID:-}" ]]; then
    echo "Starting mcp-server (room $ROOM_ID, port $MCP_HTTP_PORT)..."
  else
    echo "Starting mcp-server (room via X-Room-Id, port $MCP_HTTP_PORT)..."
  fi
  "$SCRIPT_DIR/mcp-server-start.sh"
else
  echo "Skipping mcp-server (set MCP_HTTP_PORT to enable; ROOM_ID optional)"
fi

# Start App API (subscription management)
echo "Starting app-api..."
PORT="$APP_API_PORT" "$SCRIPT_DIR/app-api-start.sh"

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
