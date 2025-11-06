#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "🔄 Restarting app-api..."

"$SCRIPT_DIR/app-api-stop.sh"
sleep 2
"$SCRIPT_DIR/app-api-start.sh"

echo "✅ app-api restarted"
