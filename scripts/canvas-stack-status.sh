#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "EmbraceBoard Stack Status"
echo "========================="
echo ""

"$SCRIPT_DIR/canvas-server-status.sh" || echo "canvas-server-status.sh not found"
echo ""
"$SCRIPT_DIR/llm-service-status.sh" || echo "llm-service-status.sh not found"
echo ""
"$SCRIPT_DIR/app-api-status.sh" || echo "app-api-status.sh not found"

