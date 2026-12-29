#!/usr/bin/env bash
set -euo pipefail

# Honor 7X (Android 8.0, ARM64, 4 GB RAM) Termux installation script for wa-bot-manager.
# Does NOT touch temp/DonixBot-MD-deploy/, does NOT start the WhatsApp bot,
# and does NOT execute `pm2 resurrect`.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SERVER_DIR="${PROJECT_ROOT}/manager-server"

echo "Installing Termux packages (nodejs-lts, git, curl)..."
pkg update -y
pkg install -y nodejs-lts git curl

echo "Node: $(node -v) | npm: $(npm -v)"

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Installing PM2 globally..."
  npm install -g pm2
else
  echo "PM2 already installed: $(pm2 -v)"
fi

echo "Installing manager-server production dependencies (no native build addons)..."
cd "${SERVER_DIR}"
npm install --omit=dev --no-audit --no-fund

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "Created manager-server/.env from .env.example."
  echo "ACTION REQUIRED before starting:"
  echo "  1. Generate JWT_SECRET: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
  echo "  2. Generate ADMIN_PASSWORD_HASH: npm run hash-password -- \"<strong-password>\""
  echo "  3. Edit manager-server/.env and keep BOT_INTEGRATION_MODE=mock during initial checks."
else
  echo "Existing manager-server/.env preserved."
fi

echo "Installation complete. Run ./scripts/termux-start.sh once .env is configured."
