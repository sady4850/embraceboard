#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"

# Ensure logs directory exists
mkdir -p "$SCRIPT_DIR/../logs"

cd "$CANVAS_SERVER_DIR"

echo "🔧 Starting Canvas Server in development mode..."
echo "📝 Press Ctrl+C to stop"

yarn dev
