#!/usr/bin/env bash
set -euo pipefail

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-3000}"
URL="http://${HOST}:${PORT}/api/server/health"

echo "Checking manager health at ${URL}..."
if command -v curl >/dev/null 2>&1; then
  curl --fail --silent --show-error --max-time 5 "${URL}"
  echo ""
else
  node -e "fetch('${URL}').then(async r => { const t = await r.text(); console.log(t); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); });"
fi
