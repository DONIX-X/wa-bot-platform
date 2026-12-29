# ARM64 / Termux Dependency Audit

## Scope

This audit uses package declarations and source usage only. No ARM64 device install or runtime test has been performed.
Do not claim compatibility until Termux install and smoke tests are run on the Honor 7X.

| Dependency | Classification | ARM64 Termux risk | Initial disposition |
| --- | --- | --- | --- |
| `@whiskeysockets/baileys` | JavaScript with native transitive dependencies | Moderate; WebSocket and libsignal compatibility must be tested | Keep pinned for controlled testing |
| `libsignal` | Native/compiled transitive crypto components | High; platform package availability and ABI compatibility uncertain | Keep; test install and a non-network auth-state test |
| `sharp` | Native prebuilt binary or source build | High; Android binaries or build toolchains may be unavailable | Optional until image commands are needed; do not preemptively upgrade |
| `jimp` | Pure JavaScript by default | Low to moderate; older versions and transitive native packages can conflict | Prefer Jimp-only image paths; keep fallback where possible |
| `ffmpeg-static` | Downloaded native FFmpeg binary | High; binary targets Linux desktop/Android inconsistencies | Mark optional; use system `ffmpeg` in Termux only after `termux-info` verification |
| `fluent-ffmpeg` | JavaScript wrapper | Low; requires a working native ffmpeg executable | Keep; configure no hardcoded binary until system ffmpeg is tested |
| `@ffmpeg/ffmpeg` | JavaScript/WASM | Moderate; memory and WASM support vary | Optional and memory-intensive |
| `ws` / `node-webpmux` | JavaScript/native transitive components | Moderate; test WebSocket startup with Baileys | Keep pinned |
| `pino`, `node-cache`, `axios`, `cheerio`, `jsdom` | Pure JavaScript | Low | Keep unless feature testing shows bloat |
| `ytdl-core`, `yt-dlp` wrappers | JavaScript plus external download behavior | Low native risk; high network/process risk | Optional and outside core pairing |

## Installation plan

1. Use Node 22 or 24 from Termux and record `uname -m`, `node -v`, `npm -v`, and `termux-info`.
2. Install a clean immutable source copy and run `npm ci --ignore-scripts` if package scripts are uncertain.
3. Then enable only required install scripts with a documented package-level retry.
4. Run `npm ls`, `node -e "require('@whiskeysockets/baileys')"` and focused import checks.
5. Run media dependencies only if used: Sharp/Jimp, ffmpeg, and WebSocket/Baileys imports.
6. Capture first-run memory and disk usage with `pm2` mock-control disabled.

Do not upgrade Baileys or native dependencies as a batch. Any upgrade requires a separate compatibility branch and pairing test.
