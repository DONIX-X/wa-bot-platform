# Security Architecture

## Protected WhatsApp Data

- `temp/DonixBot-MD-deploy/` and its ~7,321 session files are strictly **read-only**.
- [sessionGuard.js](file:///E:/Projects/WA%20projects/WA%20BOT%20app/manager-server/src/utils/sessionGuard.js) aborts startup if `DATA_DIR`, `LOG_DIR`, or `DB_PATH` point inside `BOT_DIR`, any `session` directory, `pairing_sessions`, `auth_info`, or `baileys_store.json`.
- Manager SQLite stores manager metadata only — never WhatsApp sessions, credentials, pairing secrets, or private messages.

## Authentication & Authorization

- Passwords stored as `scrypt$<16-byte-salt>$<64-byte-hash>` verified with `crypto.timingSafeEqual`.
- HS256 JWTs signed with `JWT_SECRET` (>= 16 chars; placeholders rejected).
- Every JWT carries a unique `jti` stored in SQLite `auth_sessions`; logout and refresh revoke `jti` persistently across restarts.
- Brute-force lockout after `MAX_FAILED_LOGINS` consecutive failures (default `5` for `300s`).
- Fail-closed startup (`503 AUTH_NOT_CONFIGURED`) when secrets are unset.

## Process & Command Safety

- **Zero arbitrary shell endpoints** (`/exec`, `/shell`, `/terminal`, `/cmd` return `404`).
- `Pm2CliAdapter` invokes `execFile('pm2', ...)` with `shell: false`, `timeout: 10000`, strict process allowlist (`ALLOWED_PM2_PROCESSES`), and hard blocklist (`resurrect`, `delete`, `kill`, `flush`, `reset`, `save`).
- Deployment actions require explicit `{ "confirm": true }` and remain in `mock` mode unless both `BOT_INTEGRATION_MODE=pm2` and `ENABLE_LIVE_BOT_CONTROL=true` are set.

## HTTP, CORS & Logging Hardening

- `helmet` security headers; `X-Powered-By` disabled.
- Restricted CORS (`CORS_ORIGINS` empty blocks cross-origin browser requests by default).
- Global and auth-specific rate limiting (`RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`).
- `64kb` JSON payload cap, `15s` request timeout, `5s` keep-alive timeout.
- Recursive log & audit redaction ([redact.js](file:///E:/Projects/WA%20projects/WA%20BOT%20app/manager-server/src/utils/redact.js)) scrubs `password`, `secret`, `token`, `authorization`, `cookie`, `credential`, `api_key`, `pairing_code`, and `session` keys.
