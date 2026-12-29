#!/usr/bin/env bash
set -euo pipefail

# Stops ONLY wa-bot-manager. Never affects the existing WhatsApp bot process.

if ! command -v pm2 >/dev/null 2>&1; then
  echo "PM2 not installed; stop the foreground Node process with Ctrl+C."
  exit 1
fi

echo "Stopping wa-bot-manager..."
pm2 stop wa-bot-manager
pm2 status wa-bot-manager
