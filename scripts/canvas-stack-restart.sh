#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting Canvas stack..."

"$SCRIPT_DIR/canvas-stack-stop.sh" >/dev/null 2>&1
sleep 1

# Clean logs
rm -f "$SCRIPT_DIR/../logs/canvas-server.log" "$SCRIPT_DIR/../logs/canvas-chat-dev.log"

"$SCRIPT_DIR/canvas-stack-start.sh"

