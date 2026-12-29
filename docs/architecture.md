# Architecture (Phase 2)

## Overview

The **WA BOT app** manager backend is a lightweight Node.js + Express + SQLite control plane tailored for an **Honor 7X (Android 8.0, ARM64, 4 GB RAM)** running **Termux** and **PM2** alongside the existing DONIX MD WhatsApp bot (`temp/DonixBot-MD-deploy/`, strictly **read-only**).

```text
Flutter App (future mobile_app/)
        |  Wi-Fi LAN / Tailscale + Bearer JWT + SSE
        v
Manager Server (manager-server/ — PM2: wa-bot-manager)
  Express 4 + Helmet + Restricted CORS + Rate Limiter + Timeouts
  - AuthService        (scrypt + HS256 JWT + SQLite session revocation + lockout)
  - BotAdapter         (MockBotAdapter; NEVER creates a second WA socket)
  - Pm2Adapter         (MockPm2Adapter default; allowlisted Pm2CliAdapter opt-in)
  - EventBusService    (bounded SSE live updates, max 5 clients)
  - ConnectionService  (local Wi-Fi / Tailscale interface detection)
  - SystemMetrics      (RAM/CPU/disk/process heap via node:os & fs.statfsSync)
  - SQLite Database    (built-in node:sqlite, WAL mode, versioned migrations)
```

## Database Tables (Manager Metadata Only)

- `schema_migrations` — versioned migration tracking
- `manager_accounts` — manager username, `scrypt` password hash, lockout metadata
- `auth_sessions` — JWT `jti`, client metadata, expiration, revocation timestamp
- `deployment_history` — explicit deploy/stop/restart audit trail (max 300 rows)
- `app_settings` — allowlisted manager preferences
- `connection_metadata` — recent client connection labels/types (max 50 rows)
- `audit_events` — recursively redacted security & operational events (max 500 rows)

WhatsApp session files, auth credentials, pairing secrets, and private messages are **never** stored.

## Existing DONIX MD Integration Requirements

To move from `MockBotAdapter` to live bot pairing/status later **without** modifying session files directly or opening a second WhatsApp socket, the existing DONIX MD process would need to expose a dedicated, localhost-only authenticated IPC/HTTP endpoint inside its own process that:

1. Returns sanitized connection state (`connected`, `uptime`, `jid` masked).
2. Handles pairing-code requests using its **existing** Baileys socket and returns only a short-lived pairing code.
3. Accepts zero arbitrary shell commands or raw filesystem reads.

Until that explicit bot-side interface exists and is approved, `MockBotAdapter` remains active and live pairing refuses with `501 PAIRING_BRIDGE_NOT_CONFIGURED`.
