'use strict';

/**
 * PM2 configuration for WA BOT Manager Server ONLY.
 * Intentionally does NOT manage or start the WhatsApp bot process
 * and must NEVER be paired with `pm2 resurrect`.
 */
module.exports = {
  apps: [
    {
      name: 'wa-bot-manager',
      script: 'src/app.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '220M',
      node_args: '--max-old-space-size=192',
      env: {
        NODE_ENV: 'production',
      },
      out_file: './logs/pm2-out.log',
      error_file: './logs/pm2-error.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      kill_timeout: 5000,
    },
  ],
};
