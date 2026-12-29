#!/usr/bin/env bash
set -euo pipefail
umask 077

BASE_DIR="${WA_BOT_TERMUX_HOME:-${HOME}/wa-bot-runtime}"
DEPENDENCY_DIR="${BASE_DIR}/dependencies"
RUNTIME_DIR="${BASE_DIR}/instances"
BACKUP_DIR="${BASE_DIR}/source-backups"

case "$(cd "$(dirname "${BASE_DIR}")" 2>/dev/null && pwd)/$(basename "${BASE_DIR}")" in
  *DonixBot-MD-deploy*|*pairing_sessions*|*/session/*)
    echo "Refusing protected or session runtime directory." >&2
    exit 1
    ;;
esac

mkdir -p "${DEPENDENCY_DIR}" "${RUNTIME_DIR}" "${BACKUP_DIR}"

cat <<EOF
Writable runtime layout prepared:
  dependencyDir=${DEPENDENCY_DIR}
  runtimeDir=${RUNTIME_DIR}
  sourceBackupDir=${BACKUP_DIR}
EOF

cat <<EOF

No packages were installed.
No PM2 process was started.
No WhatsApp socket was started.
EOF
