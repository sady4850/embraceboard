#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

"$SCRIPT_DIR/llm-service-stop.sh" || true

SERVICE_DIR="$SCRIPT_DIR/../src/llm-service"
cd "$SERVICE_DIR"
echo "📦 Rebuilding..."
if command -v yarn >/dev/null 2>&1; then
  yarn build
else
  npm run build
fi

"$SCRIPT_DIR/llm-service-start.sh"
echo "✅ llm-service restarted"

