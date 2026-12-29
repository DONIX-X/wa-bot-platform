#!/usr/bin/env bash
set -euo pipefail

# Starts ONLY wa-bot-manager via PM2 (220 MB restart limit, 192 MB Node heap cap).
# Never calls `pm2 resurrect` and never starts the WhatsApp bot.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd "${SCRIPT_DIR}/../manager-server" && pwd)"

cd "${SERVER_DIR}"

if [ ! -f ".env" ]; then
  echo "Missing manager-server/.env. Run scripts/termux-install.sh and configure secrets first."
  exit 1
fi

if command -v pm2 >/dev/null 2>&1; then
  echo "Starting wa-bot-manager via PM2 (ecosystem.config.cjs)..."
  pm2 start ecosystem.config.cjs --only wa-bot-manager
  pm2 status wa-bot-manager
else
  echo "PM2 not found; starting wa-bot-manager in foreground (192 MB heap cap)..."
  exec node --max-old-space-size=192 src/app.js
fi
