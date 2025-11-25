#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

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

export VITE_LLM_SERVICE_URL="${VITE_LLM_SERVICE_URL:-http://localhost:3001}"
export VITE_CANVAS_AUTH_ENABLED="${VITE_CANVAS_AUTH_ENABLED:-1}"
export VITE_APP_API_URL="${VITE_APP_API_URL:-http://localhost:8787}"
export VITE_SESSION_ENDPOINT="${VITE_SESSION_ENDPOINT:-/api/session}"
# Set Clerk publishable key explicitly for dev AuthShell
export VITE_CLERK_PUBLISHABLE_KEY="pk_test_ZXF1YWwtc3RpbmdyYXktOTAuY2xlcmsuYWNjb3VudHMuZGV2JA"

if [[ -n "$PUBLIC_URL" ]]; then
  export FRONTEND_URL="${FRONTEND_URL:-$PUBLIC_URL}"
  export CHECKOUT_SUCCESS_URL="${CHECKOUT_SUCCESS_URL:-${PUBLIC_URL}?subscribed=true}"
  export CHECKOUT_CANCEL_URL="${CHECKOUT_CANCEL_URL:-${PUBLIC_URL}/pricing}"
  export VITE_APP_PLUS_APP="${VITE_APP_PLUS_APP:-$PUBLIC_URL}"
  export VITE_AUTH_SERVICE_URL="${VITE_AUTH_SERVICE_URL:-$PUBLIC_URL}"
fi

if [ -z "$VITE_CLERK_PUBLISHABLE_KEY" ]; then
  echo "⚠️  VITE_CLERK_PUBLISHABLE_KEY not set — AuthShell will be disabled."
fi

echo "🔄 Restarting EmbraceBoard stack..."
echo "   FRONTEND_URLS=${FRONTEND_URLS}"
if [[ -n "$PUBLIC_URL" ]]; then
  echo "   Public tunnel: $PUBLIC_URL"
fi
echo "   CHECKOUT_SUCCESS_URL=${CHECKOUT_SUCCESS_URL}"
echo "   CHECKOUT_CANCEL_URL=${CHECKOUT_CANCEL_URL}"

# Stop services (show output so we can see if it fails)
"$SCRIPT_DIR/canvas-stack-stop.sh"
sleep 1

# Force-kill any left-over processes on critical ports (MCP/LLM/Canvas)
kill_port() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -ti tcp:"$port" || true)"
    if [[ -n "$pids" ]]; then
      echo "⚠️  Killing processes on port $port: $pids"
      kill -9 $pids 2>/dev/null || true
    fi
  else
    echo "⚠️  lsof not available; skip killing port $port"
  fi
}

# MCP HTTP (4000), llm-service (3001), canvas-server (3002)
kill_port 4000
kill_port 3001
kill_port 3002

# Clean logs (remove entire directory)
LOG_DIR="$SCRIPT_DIR/../logs"
if [[ -d "$LOG_DIR" ]]; then
  rm -rf "$LOG_DIR"
fi
mkdir -p "$LOG_DIR"

"$SCRIPT_DIR/canvas-stack-start.sh" \
  ${PUBLIC_URL:+--public-url "$PUBLIC_URL"}
