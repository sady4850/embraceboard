#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CANVAS_SERVER_DIR="$SCRIPT_DIR/../src/canvas-server"

cd "$CANVAS_SERVER_DIR"

echo "🧹 Cleaning Canvas Server..."

# Stop server if running
if [ -f "$CANVAS_SERVER_DIR/.canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh" || true
fi

# Clean build artifacts
echo "Removing dist/..."
rm -rf dist/

# Clean logs (only canvas-server logs)
echo "Removing canvas-server logs..."
rm -f "$SCRIPT_DIR/../logs/canvas-server.log"

# Clean PID file
rm -f .canvas-server.pid

# Optionally clean node_modules (with confirmation)
if [ "$1" = "--full" ]; then
  read -p "Remove node_modules? (y/N) " -n 1 -r
  echo
  if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo "Removing node_modules/..."
    rm -rf node_modules/
    echo "Run 'yarn install' to reinstall dependencies"
  fi
fi

echo "✅ Cleanup complete"
