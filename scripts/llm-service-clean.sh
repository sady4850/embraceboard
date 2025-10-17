#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_DIR="$SCRIPT_DIR/../src/llm-service"

cd "$SERVICE_DIR"
echo "🧹 Cleaning llm-service build artifacts..."
[ -d dist ] && rm -rf dist && echo "  ✓ Removed dist/"
if [ "$1" == "--all" ] || [ "$1" == "-a" ]; then
  [ -d node_modules ] && rm -rf node_modules && echo "  ✓ Removed node_modules/"
fi
echo "✅ Clean complete"

