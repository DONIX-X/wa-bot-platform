# WA BOT app

Private multi-user (**maximum 5 registered users including admin**) WhatsApp bot hosting and management platform built for an **Honor 7X (Android 8.0, ARM64, 4 GB RAM, Termux, Node v24, PM2)** using the existing DONIX MD bot architecture.

## Current Status

| Component | Path | Status |
| --- | --- | --- |
| Multi-User Manager Backend (v0.3.0) | [manager-server/](file:///E:/Projects/WA%20projects/WA%20BOT%20app/manager-server) | **Implemented & tested** (`26/26` tests passing, SQLite schema v2, RBAC, mock isolation) |
| Documentation & DONIX MD Inspection | [docs/](file:///E:/Projects/WA%20projects/WA%20BOT%20app/docs) | Includes [donix-multi-instance.md](file:///E:/Projects/WA%20projects/WA%20BOT%20app/docs/donix-multi-instance.md) compatibility report |
| Termux & Backup Scripts | [scripts/](file:///E:/Projects/WA%20projects/WA%20BOT%20app/scripts) | Install, start, stop, health, SQLite backup, structure verify |
| Flutter Mobile App | `mobile_app/` | Pending Flutter SDK installation |
| Existing Production DONIX MD Bot | `temp/DonixBot-MD-deploy/` | **Read-only, untouched** (not modified or deployed) |

## Quick Start (Local Development)

```powershell
cd manager-server
npm install
Copy-Item .env.example .env
# Generate JWT_SECRET and ADMIN_PASSWORD_HASH into .env
npm test
npm start
```

Read [docs/donix-multi-instance.md](file:///E:/Projects/WA%20projects/WA%20BOT%20app/docs/donix-multi-instance.md) before enabling live multi-instance execution on the Honor 7X.
