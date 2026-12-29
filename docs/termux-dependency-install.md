# External Writable Dependency Installation

This procedure is manual. It does not install anything unless the user approves and runs the commands.

## Layout

```text
$HOME/wa-bot-runtime/
  dependencies/node_modules/
  instances/
  source-backups/
```

The immutable source under `deployment/bot-source/` is not modified.

## Prepare directories

```bash
bash scripts/prepare-termux-dependency-layout.sh
export WA_BOT_DEPENDENCY_DIR="$HOME/wa-bot-runtime/dependencies"
mkdir -p "$WA_BOT_DEPENDENCY_DIR"
```

## Install pinned dependencies externally

Copy the reviewed package manifest and lockfile into the external dependency directory as review artifacts. Do not copy runtime source there.

Example:

```bash
cp deployment/bot-source/package.json "$WA_BOT_DEPENDENCY_DIR/package.json"
cp deployment/bot-source/package-lock.json "$WA_BOT_DEPENDENCY_DIR/package-lock.json"
cd "$WA_BOT_DEPENDENCY_DIR"
```

Then run manually:

```bash
cd "$WA_BOT_DEPENDENCY_DIR"
npm install --ignore-scripts --package-lock=false
```

This is intentionally not a blind install: package scripts remain disabled until native packages are reviewed. Do not run it on the phone yet.

To install with the locked dependency list instead, use a controlled copy of the lockfile and run:

```bash
cd "$WA_BOT_DEPENDENCY_DIR"
npm ci --ignore-scripts
```

Never install dependencies inside `deployment/bot-source/`.

## Resolve modules

Set `NODE_PATH` for diagnostic and managed launches:

```bash
export NODE_PATH="$WA_BOT_DEPENDENCY_DIR/node_modules"
```

For the source's dynamic ESM imports, use the supplied loader:

```bash
export NODE_OPTIONS="--experimental-loader=$PWD/scripts/termux-module-loader.mjs"
```

Run this only after the external dependency directory has been populated and the source manifest has been verified.
On Termux, if the loader path is not accepted, use:

```bash
export NODE_OPTIONS="--experimental-loader=file://$PWD/scripts/termux-module-loader.mjs"
```

Native executable resolution remains separate: Termux packages such as `ffmpeg` must be added to `PATH`, not copied into source.

## Package-specific review

- Baileys: import only; do not construct a socket.
- WebSocket: import only.
- libsignal: import and native load check only.
- Jimp: load and generate a 1x1 in-memory or temp image.
- Sharp: test import only if it is required; record native load failure exactly.
- FFmpeg: run `ffmpeg -version` and the lavfi tone test only.

No package version should change without a separate compatibility review.

## Rollback

The external layout is additive and does not remove existing files:

1. Stop no existing PM2 process unless you intentionally select it; do not use `pm2 delete` or `pm2 resurrect`.
2. Rename or remove only a newly created `$HOME/wa-bot-runtime/dependencies` test copy after reviewing it.
3. Restore shell/Termux settings only from the timestamped `$HOME/wa-bot-preflight-backups/<stamp>/` copy.
4. Re-run source verification:

   ```bash
   node scripts/source-fingerprint.js deployment/bot-source --verify
   ```
