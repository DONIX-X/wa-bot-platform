# WA BOT Manager Server (Phase 2)

Lightweight Express + SQLite (`node:sqlite`) backend for **Honor 7X (Android 8.0, ARM64, 4 GB RAM, Termux, Node v24, PM2)**.

## Highlights

- **Zero native npm addons:** Uses Node 24's built-in `node:sqlite` (`DatabaseSync`, WAL mode) + `express`, `dotenv`, `helmet`, `cors`.
- **Honor 7X tuned:** `--max-old-space-size=192`, PM2 `max_memory_restart: '220M'`, bounded ring buffers (`300`), capped SSE clients (`5`), `15s` request timeouts, 2 MB rotating logs.
- **Session-safe by design:** [sessionGuard.js](file:///E:/Projects/WA%20projects/WA%20BOT%20app/manager-server/src/utils/sessionGuard.js) blocks manager DB/data/logs from overlapping `temp/DonixBot-MD-deploy/` or any `session/` folder.
- **Mock-first integration:** `MockBotAdapter` & `MockPm2Adapter` default; no second WhatsApp socket; no arbitrary shell execution; `pm2 resurrect`/`delete`/`kill` hard-blocked.
- **Persistent security:** `scrypt` password hashing, HS256 JWT with SQLite `auth_sessions` revocation, account lockout, Helmet, restricted CORS, rate limiting, recursive log redaction.

## Scripts

- `npm start` — Run server with `--max-old-space-size=192`
- `npm run start:dev` — Watch mode for local development
- `npm test` — Run all automated unit/integration/safety tests (`node --test`)
- `npm run hash-password -- "<password>"` — Generate an `scrypt` hash for `.env`
