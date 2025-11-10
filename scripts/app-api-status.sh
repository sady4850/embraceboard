#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_DIR="$PROJECT_ROOT/logs"

echo "📊 app-api Status:"
echo "===================="

# Check if running on port
if lsof -ti:8787 >/dev/null 2>&1; then
  PID=$(lsof -ti:8787)
  echo "✅ Running on port 8787 (PID: $PID)"

  # Check health endpoint
  if curl -s http://localhost:8787/health >/dev/null 2>&1; then
    HEALTH=$(curl -s http://localhost:8787/health)
    echo "✅ Health check passed"
    echo "$HEALTH" | python3 -m json.tool 2>/dev/null || echo "$HEALTH"
  else
    echo "⚠️  Health check failed"
  fi
else
  echo "❌ Not running"
fi

echo ""
echo "Logs: $LOG_DIR/app-api.log"
