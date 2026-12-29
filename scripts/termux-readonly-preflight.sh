#!/usr/bin/env bash
set -uo pipefail

umask 077
echo "WA BOT Honor 7X Read-Only Preflight"
echo "No package changes, PM2 lifecycle operations, WhatsApp connections or deployments."
echo "================================================"

echo "[Android]"
if command -v getprop >/dev/null 2>&1; then
  getprop ro.build.version.release 2>/dev/null | sed 's/^/  Android release: /'
  getprop ro.build.version.sdk 2>/dev/null | sed 's/^/  Android SDK: /'
  getprop ro.product.model 2>/dev/null | sed 's/^/  Model: /'
else
  echo "  getprop: unavailable"
fi

echo "[Termux]"
if command -v termux-info >/dev/null 2>&1; then
  termux-info 2>/dev/null \
    | grep -E '^(Termux version|Termux package|Android version|UPDATER|Device model|CPU|Architecture)' \
    | sed 's/^/  /' \
    || echo "  termux-info: output unavailable"
else
  echo "  termux-info: unavailable"
fi
printf '  Prefix: %s\n' "${PREFIX:-unknown}"

echo "[Architecture and CPU]"
uname -m 2>/dev/null | sed 's/^/  uname -m: /'
getprop ro.product.cpu.abi 2>/dev/null | sed 's/^/  Primary ABI: /'
if [ -r /proc/cpuinfo ]; then
  grep -m1 -E '^(Hardware|Processor|model name|BogoMIPS):' /proc/cpuinfo \
    | sed 's/^/  CPU: /'
  grep -c '^processor' /proc/cpuinfo 2>/dev/null | sed 's/^/  Logical CPUs: /'
fi

echo "[Node and package tools]"
node -v 2>/dev/null | sed 's/^/  node: /' || echo "  node: unavailable"
npm -v 2>/dev/null | sed 's/^/  npm: /' || echo "  npm: unavailable"
if command -v pm2 >/dev/null 2>&1; then
  pm2 --version 2>/dev/null | sed 's/^/  pm2: /' || echo "  pm2: version unavailable"
else
  echo "  pm2: unavailable"
fi

echo "[Memory]"
if [ -r /proc/meminfo ]; then
  grep -E '^(MemTotal|MemAvailable|SwapCached|SwapTotal|SwapFree):' /proc/meminfo
else
  echo "  /proc/meminfo unavailable"
fi

echo "[Storage]"
if command -v df >/dev/null 2>&1; then
  df -h "$HOME" 2>/dev/null
else
  echo "  df unavailable"
fi

echo "[PM2 read-only process inspection]"
if command -v pm2 >/dev/null 2>&1; then
  PM2_FILE="$(mktemp "${TMPDIR:-/tmp}/wa-bot-pm2-jlist.XXXXXX")"
  if pm2 jlist >"${PM2_FILE}" 2>/dev/null; then
    if command -v node >/dev/null 2>&1; then
      node - "${PM2_FILE}" <<'NODE'
const fs = require('node:fs');
const file = process.argv[2];
let processes;
try {
  processes = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  console.log('  pm2 jlist: invalid JSON');
  process.exit(0);
}
if (!Array.isArray(processes)) {
  console.log('  pm2 jlist: unexpected output');
  process.exit(0);
}
if (processes.length === 0) {
  console.log('  pm2 jlist: no processes reported');
  process.exit(0);
}
for (const processInfo of processes) {
  const env = processInfo.pm2_env || {};
  const summary = {
    name: processInfo.name,
    pid: processInfo.pid,
    status: env.status,
    cpuPercent: processInfo.monit ? processInfo.monit.cpu : null,
    memoryMb: processInfo.monit
      ? Math.round(processInfo.monit.memory / 1024 / 1024 * 100) / 100
      : null,
    restarts: env.restart_time,
  };
  console.log(`  ${JSON.stringify(summary)}`);
}
NODE
    else
      echo "  pm2 jlist: Node unavailable for safe JSON sanitization"
    fi
  else
    echo "  pm2 jlist: unavailable or failed"
  fi
  rm -f "${PM2_FILE}"
else
  echo "  pm2: unavailable"
fi

echo "[FFmpeg]"
if command -v ffmpeg >/dev/null 2>&1; then
  ffmpeg -hide_banner -version 2>/dev/null | sed -n '1,3p'
else
  echo "  ffmpeg: unavailable"
fi

echo "[Required package availability]"
for package in nodejs-lts git python clang make cmake pkg-config ffmpeg pm2; do
  if command -v dpkg >/dev/null 2>&1 &&
     dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q 'install ok installed'; then
    echo "  $package: installed"
  elif command -v "$package" >/dev/null 2>&1; then
    echo "  $package: executable available"
  else
    echo "  $package: missing"
  fi
done

echo "[Temporary module resolution]"
MODULE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/wa-bot-module-test.XXXXXX")"
cleanup_module_test() {
  rm -rf "${MODULE_DIR}"
}
trap cleanup_module_test EXIT
mkdir -p "${MODULE_DIR}/node_modules/cjs-pkg" "${MODULE_DIR}/node_modules/esm-pkg"
cat >"${MODULE_DIR}/node_modules/cjs-pkg/package.json" <<'JSON'
{"name":"cjs-pkg","exports":"./index.cjs"}
JSON
cat >"${MODULE_DIR}/node_modules/cjs-pkg/index.cjs" <<'JS'
module.exports = 'cjs-ok';
JS
cat >"${MODULE_DIR}/node_modules/esm-pkg/package.json" <<'JSON'
{"name":"esm-pkg","type":"module","exports":"./index.js"}
JSON
cat >"${MODULE_DIR}/node_modules/esm-pkg/index.js" <<'JS'
export default 'esm-ok';
JS
cat >"${MODULE_DIR}/test.cjs" <<'JS'
console.log('  CJS require: ' + require('cjs-pkg'));
JS
cat >"${MODULE_DIR}/test.mjs" <<'JS'
import value from 'esm-pkg';
console.log('  ESM import: ' + value);
JS
if command -v node >/dev/null 2>&1; then
  NODE_PATH="${MODULE_DIR}/node_modules" node "${MODULE_DIR}/test.cjs" 2>&1 \
    | sed 's/^/  /'
  NODE_PATH="${MODULE_DIR}/node_modules" node "${MODULE_DIR}/test.mjs" 2>&1 \
    | sed 's/^/  /'
else
  echo "  CJS and ESM resolution: unavailable because Node is missing"
fi

echo "[Safety]"
echo "  No PM2 lifecycle command was invoked."
echo "  No package was installed or upgraded."
echo "  No WhatsApp socket was started."
