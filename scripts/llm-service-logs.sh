#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
LOG_FILE="$PROJECT_ROOT/logs/llm-service.log"

if [ ! -f "$LOG_FILE" ]; then
  echo "⚠️  No log file found: $LOG_FILE"
  exit 1
fi

if [ "$1" == "-f" ] || [ "$1" == "--follow" ]; then
  tail -f "$LOG_FILE"
elif [ "$1" == "-n" ] && [ -n "$2" ]; then
  tail -n "$2" "$LOG_FILE"
else
  tail -n 50 "$LOG_FILE"
fi

