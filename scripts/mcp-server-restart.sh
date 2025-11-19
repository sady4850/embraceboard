#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

"$SCRIPT_DIR/mcp-server-stop.sh"
"$SCRIPT_DIR/mcp-server-start.sh"
