# API Reference (`/api/*`)

Base URL: `http://<HOST>:<PORT>/api`

All responses return JSON: `{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "code", "message" } }`.
All endpoints except `GET /api/server/health` (`GET /health`) and `POST /api/auth/login` require `Authorization: Bearer <jwt>`.

## Authentication
- `POST /api/auth/login` — Body: `{ "username", "password", "clientLabel"? }`. Returns JWT + expiry. Lockout on repeated failures (`429 ACCOUNT_LOCKED`).
- `POST /api/auth/logout` — Revokes JWT `jti` in SQLite `auth_sessions`.
- `GET /api/auth/status` — Verifies token, returns `{ authenticated, user, expiresAt, activeSessions }`.
- `POST /api/auth/refresh` — Rotates JWT and revokes previous `jti`.

## Users (`admin` role only)
Hard cap: **1 administrator + up to 4 normal users = 5 total registered users**.
- `GET /api/users` — Returns `{ totalUsers, maxUsers, availableSlots, users }` (never exposes `password_hash`).
- `POST /api/users` — Body: `{ "username", "password", "role": "user" }`. Returns `409 ADMIN_LIMIT_REACHED` if attempting to create a second administrator, and `409 USER_LIMIT_REACHED` on a 6th total user.
- `DELETE /api/users/:id` — Revokes all sessions and deletes user (`409` if last admin or user still has running instance; `400` if self).

## Instances (Authenticated; scoped to owner for `user`, all for `admin`)
- `GET /api/instances` — Returns `{ summary, instances }` including sanitized `config` and shared-source `launchSpec` (raw `sessionDir`/`workingDir` paths are never exposed).
- `POST /api/instances` — Body: `{ "name", "ownerId"? }`. Creates isolated instance metadata (1 instance per user; max 5 total).
- `GET /api/instances/:id` — Returns instance details, `config`, `launchSpec`, PM2 process status, and isolated pairing status.
- `DELETE /api/instances/:id` — Deletes stopped instance (`409 INSTANCE_RUNNING` if active).
- `GET /api/instances/:id/config` — Returns isolated per-instance config (`botName`, `commandMode`, `maxMemoryMb`, `enableCompanionSessions: false`).
- `PATCH /api/instances/:id/config` — Updates allowlisted keys only (`botName`, `commandMode` in `private|public`, `maxMemoryMb` in `128..1024`). Rejects arbitrary env/session/shell keys with `400 INVALID_INPUT`.

## Per-Instance Pairing (Owner or Admin; never auto-deploys)
- `POST /api/instances/:id/pair` — Body: `{ "phoneNumber" }` (7–15 digits). Returns simulated pairing code in `mock` mode (masked phone only stored), or `501 PAIRING_BRIDGE_NOT_CONFIGURED` otherwise.
- `GET /api/instances/:id/pair/status` — Returns pairing status for that instance only.

## Per-Instance Deployment (Owner or Admin; requires `{ "confirm": true }`)
- `POST /api/instances/:id/deploy` — Runs resource guard (RAM, storage, concurrent limit) before deploying; rejects with `507 INSUFFICIENT_RESOURCES` if unsafe.
- `POST /api/instances/:id/stop` — Stops only that instance.
- `POST /api/instances/:id/restart` — Restarts that instance (runs resource guard if currently stopped) and increments restart count.
- `GET /api/instances/:id/logs?limit=100` — Returns logs isolated to that instance's PM2 process.
- `GET /api/instances/:id/history?limit=50` — Returns deployment history for that instance.

## Server & Monitoring
- `GET /api/server/health` *(public; `/health`)* — Service health, SQLite `schemaVersion: 3`, `integrationMode`, `authConfigured`.
- `GET /api/server/status` — Runtime info + role-scoped `dashboard` counts (users/instances).
- `GET /api/server/audit` *(admin only)* — Redacted audit log events.
- `GET /api/monitor/resources?historyLimit=15` — Host RAM/CPU/storage, `activeInstances`, `canDeployAnother`, `deployBlockReasons`, `limits`, and SQLite snapshots.
- `GET /api/monitor/events` — Role/owner-filtered SSE live updates stream (`MAX_SSE_CLIENTS=5`).

## Connection & Settings
- `GET /api/connection/status` — Bind scope, Wi-Fi LAN candidates, Tailscale detection, `remoteVerified: false`.
- `GET /api/settings` — Persisted manager settings.
- `PATCH /api/settings` *(admin only)* — Allowlisted keys only.

## Legacy Admin Compatibility Routes
- `GET /api/bot/status`, `POST /api/bot/pair`, `GET /api/bot/pair/status` *(admin only)*
- `POST /api/deployment/{deploy,stop,restart}`, `GET /api/deployment/{logs,history}` *(admin only)*
