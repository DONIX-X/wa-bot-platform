#!/usr/bin/env bash
set -euo pipefail
umask 077
if [ -z "${HOME:-}" ]; then
  echo "HOME is unavailable; refusing to create a backup." >&2
  exit 1
fi

BACKUP_ROOT="${HOME}/wa-bot-preflight-backups"
mkdir -p "${BACKUP_ROOT}"

STAMP="$(date +%Y%m%d-%H%M%S)"
if ! DEST="$(mktemp -d "${BACKUP_ROOT}/preflight-${STAMP}-XXXXXX")"; then
  echo "Unable to create a unique backup directory." >&2
  exit 1
fi

backup_file() {
  local source="$1"
  if [ -f "${source}" ]; then
    cp "${source}" "${DEST}/"
    chmod 600 "${DEST}/$(basename "${source}")"
  fi
}

backup_file "${HOME}/.bashrc"
backup_file "${HOME}/.profile"
backup_file "${HOME}/.bash_profile"
backup_file "${HOME}/.termux/termux.properties"

echo "Termux configuration backup created at ${DEST}"
