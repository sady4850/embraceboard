#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting Canvas Server..."

# Stop if running
if [ -f "$SCRIPT_DIR/../src/canvas-server/.canvas-server.pid" ]; then
  "$SCRIPT_DIR/canvas-server-stop.sh"
  sleep 1
fi

# Start
"$SCRIPT_DIR/canvas-server-start.sh"
