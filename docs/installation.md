# Installation Guide

## Prerequisites

- **Development (Windows 11):** Node.js `>= 22.5` (v24 recommended), npm, Git. *(Flutter SDK is not required for Phase 2 backend.)*
- **Target Device (Honor 7X):** Termux (F-Droid build), Node.js v24, npm, PM2.

## Local Setup (Windows 11)

```powershell
cd manager-server
npm install
Copy-Item .env.example .env
```

Generate required secrets:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run hash-password -- "YourStrongPassword"
```

Set `JWT_SECRET` and `ADMIN_PASSWORD_HASH` in `manager-server/.env`. Keep `BOT_INTEGRATION_MODE=mock` and `ENABLE_LIVE_BOT_CONTROL=false`.

Run checks and start:

```powershell
npm test
npm start
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/server/health
```

## Termux Setup (Honor 7X)

Run on the Honor 7X inside the repository root (does **not** start the WhatsApp bot or call `pm2 resurrect`):

```bash
chmod +x scripts/termux-*.sh scripts/backup-manager.sh
./scripts/termux-install.sh
```
