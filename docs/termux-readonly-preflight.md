# Honor 7X Read-Only Preflight

Run this script only after transferring the current project files to Termux. It does not install packages or change services.

```bash
bash scripts/termux-readonly-preflight.sh
```

The script:
- reports Android, Termux, architecture, Node, npm and PM2 versions;
- reports `/proc/meminfo`, swap, storage and CPU fields;
- invokes `pm2 jlist` and `pm2 --version` only;
- removes process environment variables and credentials from PM2 output;
- creates a temporary CJS/ESM package resolution test under `$TMPDIR`;
- removes only that temporary test directory on exit;
- does not access `temp/DonixBot-MD-deploy/`;
- does not start WhatsApp or a bot process.

Save output:

```bash
bash scripts/termux-readonly-preflight.sh >"$HOME/wa-bot-readonly-preflight.txt" 2>&1
```

Review the file before sharing it. It should contain no `.env`, IPC secret, session key or WhatsApp credential.
