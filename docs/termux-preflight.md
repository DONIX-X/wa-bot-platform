# Honor 7X Termux Preflight

This phase is diagnostic only. It does not install packages, start PM2, start WhatsApp, enable live control, or modify the production bot directory.

## 1. Backup existing Termux configuration

Run:

```bash
bash scripts/termux-backup-config.sh
```

This copies only `.bashrc`, `.profile`, `.bash_profile`, and Termux properties to `$HOME/wa-bot-preflight-backups/`. It does not copy `.env`, npm credentials, session files, or stores.

## 2. Run the system diagnostics

```bash
bash scripts/termux-preflight.sh
```

For the read-only Honor 7X inspection, run only:

```bash
bash scripts/termux-readonly-preflight.sh
```

This script invokes only `pm2 jlist` and `pm2 --version`; it does not start, stop, restart, delete or resurrect processes.

Expected output categories:
- Android release and SDK
- ARM64 `uname -m`
- Node/npm versions
- PM2 version if already installed
- MemTotal/MemAvailable/Swap
- storage for `$HOME`
- package availability
- npm prefix
- FFmpeg version

## 3. Run dependency import probes

```bash
node scripts/donix-dependency-preflight.js "$PWD/deployment/bot-source"
```

The output is JSON and reports package import status, FFmpeg availability, and basic tone generation. It does not create a WhatsApp socket.

With an external dependency directory:

```bash
bash scripts/prepare-termux-dependency-layout.sh
export WA_BOT_DEPENDENCY_DIR="$HOME/wa-bot-runtime/dependencies"
export NODE_PATH="$WA_BOT_DEPENDENCY_DIR/node_modules"
export NODE_OPTIONS="--experimental-loader=$PWD/scripts/termux-module-loader.mjs"
NODE_PATH="$WA_BOT_DEPENDENCY_DIR/node_modules" \
node scripts/donix-dependency-preflight.js "$PWD/deployment/bot-source" "$WA_BOT_DEPENDENCY_DIR"
```

## 4. Run mock resource measurement

Example 60-second test with four mock children:

```bash
node scripts/mock-resource-preflight.js 60000 4
```

This reports mocked RSS samples and system memory/storage values. It does not represent real Baileys or bot capacity.

## 5. Generate and verify source fingerprint

Generate:

```bash
node scripts/source-fingerprint.js deployment/bot-source
```

Verify:

```bash
node scripts/source-fingerprint.js deployment/bot-source --verify
```

The manifest excludes `node_modules`, `.git`, session/data/temp/tmp directories, stores, and `.env`. Its hash manifest should contain only relative paths and SHA-256 digests.

## Dependency result interpretation

- `ok`: import/load probe succeeded.
- `failed`: package import failed or native module is incompatible.
- `resolved`: package path exists.
- FFmpeg `ok`: executable and 1-second generated tone succeeded.

Record exact failures but do not infer ARM64 compatibility until the result is reproduced on the Honor 7X.

## 6. Rollback

- New runtime directories are additive under `$HOME/wa-bot-runtime/`.
- Existing Termux configuration is backed up under `$HOME/wa-bot-preflight-backups/<timestamp>/`.
- Do not remove existing project or production files during preflight.
- Restore only files that you manually changed, using the timestamped backup.
