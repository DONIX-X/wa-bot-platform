#!/usr/bin/env bash
set -uo pipefail

echo "WA BOT Termux Preflight"
echo "Mode: diagnostic only (no package changes, no PM2 starts, no WhatsApp connections)"
echo "================================================"

echo "[Android]"
if command -v getprop >/dev/null 2>&1; then
  getprop ro.build.version.release 2>/dev/null | sed 's/^/  Android: /'
  getprop ro.product.model 2>/dev/null | sed 's/^/  Model: /'
  getprop ro.build.version.sdk 2>/dev/null | sed 's/^/  SDK: /'
else
  echo "  getprop unavailable"
fi

echo "[Architecture]"
uname -m 2>/dev/null | sed 's/^/  uname -m: /'
if [ -r /proc/cpuinfo ]; then
  grep -m1 -E '^(Hardware|Processor|model name|BogoMIPS):' /proc/cpuinfo \
    | sed 's/^/  CPU: /'
  grep -c '^processor' /proc/cpuinfo 2>/dev/null \
    | sed 's/^/  Logical CPUs: /'
fi

echo "[Node.js]"
node -v 2>/dev/null | sed 's/^/  node: /' || echo "  node: unavailable"
npm -v 2>/dev/null | sed 's/^/  npm: /' || echo "  npm: unavailable"

echo "[PM2]"
if command -v pm2 >/dev/null 2>&1; then
  pm2 --version 2>/dev/null | sed 's/^/  pm2: /' || echo "  pm2: command failed"
else
  echo "  pm2: not found"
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
fi

echo "[Required packages]"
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

echo "[Node module locations]"
if [ -n "${NODE_PATH:-}" ]; then
  echo "  NODE_PATH: set"
else
  echo "  NODE_PATH: unset"
fi
npm config get prefix 2>/dev/null \
  | awk -v home="${HOME:-}" '{ gsub(home, "~"); print "  npm prefix: " $0 }'

echo "[FFmpeg]"
if command -v ffmpeg >/dev/null 2>&1; then
  ffmpeg -hide_banner -version 2>/dev/null | sed -n '1,3p'
else
  echo "  ffmpeg: unavailable"
fi

echo "[Safety]"
echo "  No packages installed."
echo "  No PM2 process started or stopped."
echo "  No WhatsApp socket started."
