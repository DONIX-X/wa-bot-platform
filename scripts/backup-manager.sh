#!/usr/bin/env bash
set -euo pipefail

# Backs up ONLY the manager SQLite database and manager configuration (.env).
# NEVER reads, copies, or touches temp/DonixBot-MD-deploy/ or WhatsApp session files.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SERVER_DIR="${PROJECT_ROOT}/manager-server"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="${1:-${PROJECT_ROOT}/backups/manager-${STAMP}}"

mkdir -p "${BACKUP_DIR}"

if [ -f "${SERVER_DIR}/data/manager.sqlite" ]; then
  node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1], { readOnly: true }); db.exec(\"VACUUM INTO '\" + process.argv[2].replace(/'/g, \"''\") + \"'\"); db.close();" \
    "${SERVER_DIR}/data/manager.sqlite" "${BACKUP_DIR}/manager.sqlite"
  echo "Backed up SQLite database to ${BACKUP_DIR}/manager.sqlite"
else
  echo "No manager.sqlite found yet (skipped)."
fi

if [ -f "${SERVER_DIR}/.env" ]; then
  cp "${SERVER_DIR}/.env" "${BACKUP_DIR}/.env"
  chmod 600 "${BACKUP_DIR}/.env" || true
  echo "Backed up manager-server/.env (mode 600)."
fi

echo "Manager backup complete (WhatsApp bot and session files untouched): ${BACKUP_DIR}"
