#!/usr/bin/env bash
set -euo pipefail

# Honor 7X (4 GB RAM) Termux bootstrap script for wa-bot-manager-server.
# Does NOT start the WhatsApp bot or modify any session files.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SERVER_DIR="${PROJECT_ROOT}/manager-server"

echo "Installing Termux prerequisites (nodejs-lts, git)..."
pkg update -y
pkg install -y nodejs-lts git

echo "Node version: $(node -v)"
echo "npm version:  $(npm -v)"

echo "Installing manager-server production dependencies..."
cd "${SERVER_DIR}"
npm install --omit=dev

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "Created manager-server/.env from .env.example (BOT_DRY_RUN=true)."
  echo "Next: set API_TOKEN_SECRET and ADMIN_PASSWORD_HASH before starting."
else
  echo "Existing manager-server/.env preserved."
fi

echo "Setup complete. Run 'npm start' inside manager-server/ when ready."
