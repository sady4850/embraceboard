#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_DIR="$SCRIPT_DIR/../src/llm-service"

cd "$SERVICE_DIR"
echo "🚀 Starting llm-service in development mode..."
if command -v yarn >/dev/null 2>&1; then
  yarn dev
else
  npx nodemon --exec npx ts-node server.ts
fi

