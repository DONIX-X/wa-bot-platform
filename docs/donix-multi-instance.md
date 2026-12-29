# DONIX MD Multi-Instance Compatibility Inspection

> **Read-only inspection:** Only DONIX MD JavaScript source files were inspected (`config.js`, `settings.js`, `index.js`, `main.js`, `lib/*.js`). No files inside `temp/DonixBot-MD-deploy/session/`, `pairing_sessions/`, or `baileys_store.json` were opened, copied, or modified.

## Verdict

**DONIX MD cannot safely run multiple isolated instances from a single shared source tree without small backward-compatible changes.** Running two processes pointing at the same source folder today would collide on shared files and risk WhatsApp session conflicts.

## Exact Blockers Found

| # | File & Line(s) | Current Behavior | Multi-Instance Risk |
| --- | --- | --- | --- |
| 1 | `index.js:113`, `index.js:353` | Hardcodes `useMultiFileAuthState('./session')` and `rmSync('./session')` on logout | Ignores an explicit `SESSION_DIR` env var; relies solely on `cwd` |
| 2 | `lib/lightweight_store.js:2` | Hardcodes `const STORE_FILE = './baileys_store.json'` | No `STORE_FILE` override per instance |
| 3 | `lib/index.js:7,40`, `lib/reactions.js:8` | Uses **`__dirname`-relative** `path.join(__dirname, '../data/userGroupData.json')` | **Cross-instance collision** even when each process has a separate `cwd`! |
| 4 | `index.js:76`, `main.js:239,477,507,1253`, `lib/isBanned.js:5` | Uses `process.cwd()`-relative `./data/*.json` | Works only with isolated `cwd`, no unified `DATA_DIR` helper |
| 5 | `lib/pairingSession.js:12`, `index.js:409` | Auto-calls `restorePairingSessions()` from `path.join(process.cwd(), 'pairing_sessions')` | Opens extra Baileys sockets inside one process unless explicitly disabled |
| 6 | `settings.js:6`, `index.js:75` | Hardcodes `ownerNumber` and reads `./data/owner.json` statically | Needs `OWNER_NUMBER` / `DATA_DIR` env support per instance |
| 7 | `index.js:235`, `index.js:417-424` | Pairing code prints to stdout via `setTimeout(..., 3000)`; no `SIGINT`/`SIGTERM` graceful flush | Manager cannot securely read pairing codes via IPC or trigger clean shutdown |

## Recommended Backward-Compatible Changes (Not Applied Yet)

Apply these **only after explicit approval** on a versioned copy of the bot source (never modifying the live production folder directly):

1. Add a tiny `lib/instancePaths.js` helper resolving:
   - `SESSION_DIR` (default `path.join(process.cwd(), 'session')`)
   - `DATA_DIR` (default `path.join(process.cwd(), 'data')`)
   - `STORE_FILE` (default `path.join(process.cwd(), 'baileys_store.json')`)
   - `TEMP_DIR` / `TMP_DIR` (default `process.cwd()/temp`, `process.cwd()/tmp`)
2. Replace hardcoded `./session`, `./baileys_store.json`, `./data/*.json`, and `__dirname/../data/*.json` references with `instancePaths`.
3. Guard `restorePairingSessions()` behind `ENABLE_COMPANION_SESSIONS !== 'false'` (default `false` in managed multi-instance mode so each PM2 process owns **exactly one** Baileys socket).
4. Add env overrides for `OWNER_NUMBER`, `COMMAND_MODE`, and `BOT_NAME` in `settings.js`.
5. Add graceful `SIGINT`/`SIGTERM` handler flushing `store.writeToFile()` and closing the Baileys socket cleanly.
6. Optional future step: add a localhost-only authenticated IPC/Unix-socket bridge inside the bot for pairing-code requests and sanitized connection status.

## Shared Immutable Source Layout (Saves `node_modules` × 5)

Once the above changes are applied, each user instance uses its own lightweight directory under `manager-server/instances/<instanceId>/` while sharing one read-only `bot-source/` (`node_modules` installed once):

```text
bot-source/                        # Shared immutable code + single node_modules
manager-server/instances/
├── inst_<id1>/                    # User 1 working dir
│   ├── session/                   # Isolated WA auth state (never shared)
│   ├── data/                      # Isolated bot JSON settings/counts
│   ├── temp/
│   ├── tmp/
│   ├── baileys_store.json
│   └── .env                       # Per-instance env (SESSION_DIR, DATA_DIR, OWNER_NUMBER)
└── inst_<id2>/                    # User 2 working dir (completely separate)
```

PM2 launches each instance with `script: '<bot-source>/index.js'`, `cwd: '<instances>/<id>'`, unique `name: 'donix-inst-<shortid>'`, and a strict memory limit suited for the Honor 7X.
