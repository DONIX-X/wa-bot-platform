# Termux Deployment & Network Guide (Honor 7X)

## Target Device Profile

- **Device:** Honor 7X (Android 8.0, ARM64 / `aarch64`, 4 GB RAM)
- **Runtime:** Termux, Node.js v24, npm v12, PM2
- **Manager Budget:** `--max-old-space-size=192`, PM2 `max_memory_restart: '220M'`

## 1. Install (Honor 7X Termux)

```bash
chmod +x scripts/termux-*.sh scripts/backup-manager.sh
./scripts/termux-install.sh
```

This installs Termux packages (`nodejs-lts`, `git`, `curl`), PM2 (if missing), and pure-JS production dependencies inside `manager-server/`. It **does not** start the bot or run `pm2 resurrect`.

## 2. Configure `manager-server/.env`

```bash
cd manager-server
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm run hash-password -- "YourStrongPassword"
```

Edit `.env`:
- Set `JWT_SECRET` and `ADMIN_PASSWORD_HASH`.
- Keep `BOT_INTEGRATION_MODE=mock` and `ENABLE_LIVE_BOT_CONTROL=false` until live integration is tested and approved.
- Choose `HOST` carefully:
  - `127.0.0.1` — loopback only (safest default).
  - `<honor7x-wifi-lan-ip>` — local Wi-Fi access for the Flutter app.
  - `<honor7x-tailscale-ip>` — private remote access via Tailscale (`100.64.0.0/10`).

## 3. Local Wi-Fi & Android 8.0 Limitations

- Bind `HOST` to the phone's Wi-Fi IPv4 address (check `ifconfig` or `ip addr` in Termux) — avoid exposing to public Wi-Fi or port-forwarding on your router.
- Android 8.0 aggressively kills background apps; run `termux-wake-lock` and disable battery optimization for Termux in Android settings.
- Use a static DHCP lease on your router so the Flutter app's saved LAN URL stays valid.

## 4. Private Remote Access (Tailscale)

- Install Tailscale on both the Honor 7X and the phone running the Flutter app.
- Set `HOST` to the Honor 7X's `100.x.y.z` Tailscale IP (and optionally `TAILSCALE_IP`).
- No public VPS, port forwarding, or paid hosting required.
- Note: **remote connectivity is unverified** until tested directly on the Honor 7X.

## 5. Lifecycle & Health Commands

```bash
./scripts/termux-start.sh    # Starts ONLY wa-bot-manager via PM2
./scripts/termux-health.sh   # Verifies /api/server/health
./scripts/termux-stop.sh     # Stops ONLY wa-bot-manager
```

## 6. Safe Manager Backup (SQLite + Config Only)

```bash
./scripts/backup-manager.sh
```

Uses SQLite `VACUUM INTO` for a consistent online snapshot of `manager-server/data/manager.sqlite` plus `manager-server/.env` (mode `600`). Never touches `temp/DonixBot-MD-deploy/` or WhatsApp session files.
