'use strict';

const path = require('node:path');
const dotenv = require('dotenv');
const { assertManagerPathSafe } = require('../utils/sessionGuard');

const SERVER_ROOT = path.resolve(__dirname, '../..');
const HARD_MAX_USERS = 5;

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function parseInteger(value, fallback, min = 0) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < min) return fallback;
  return parsed;
}

function parseList(value, fallback = []) {
  if (!value) return [...fallback];
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function loadConfig(overrides = {}) {
  if (!overrides.skipDotenv) {
    dotenv.config({ path: path.join(SERVER_ROOT, '.env') });
  }

  const env = { ...process.env, ...overrides.env };
  const protectedBotDir = path.resolve(SERVER_ROOT, env.BOT_DIR || '../temp/DonixBot-MD-deploy');
  const dataDir = path.resolve(SERVER_ROOT, env.DATA_DIR || './data');
  const logDir = path.resolve(SERVER_ROOT, env.LOG_DIR || './logs');
  const instancesRoot = path.resolve(SERVER_ROOT, env.INSTANCES_ROOT || './instances');
  const dbPath = path.resolve(SERVER_ROOT, env.DB_PATH || path.join(dataDir, 'manager.sqlite'));

  // Enforce strict isolation from the read-only production WhatsApp bot & session directory.
  assertManagerPathSafe('DATA_DIR', dataDir, protectedBotDir);
  assertManagerPathSafe('LOG_DIR', logDir, protectedBotDir);
  assertManagerPathSafe('INSTANCES_ROOT', instancesRoot, protectedBotDir);
  if (env.DB_PATH !== ':memory:') {
    assertManagerPathSafe('DB_PATH', dbPath, protectedBotDir);
  }

  const integrationMode = (env.BOT_INTEGRATION_MODE || 'mock').toLowerCase();
  const safeIntegrationMode = ['mock', 'pm2'].includes(integrationMode) ? integrationMode : 'mock';
  const requestedMaxUsers = parseInteger(env.MAX_USERS, HARD_MAX_USERS, 1);

  return {
    nodeEnv: env.NODE_ENV || 'development',
    host: env.HOST || '127.0.0.1',
    port: parseInteger(env.PORT, 3000, 0),
    corsOrigins: parseList(env.CORS_ORIGINS),
    jwtSecret: env.JWT_SECRET || env.API_TOKEN_SECRET || '',
    tokenTtlSeconds: parseInteger(env.TOKEN_TTL_SECONDS, 86400, 60),
    adminUsername: env.ADMIN_USERNAME || 'admin',
    adminPasswordHash: env.ADMIN_PASSWORD_HASH || '',
    maxUsers: Math.min(requestedMaxUsers, HARD_MAX_USERS),
    maxInstances: Math.min(parseInteger(env.MAX_INSTANCES, HARD_MAX_USERS, 1), HARD_MAX_USERS),
    maxConcurrentInstances: Math.min(parseInteger(env.MAX_CONCURRENT_INSTANCES, 2, 1), HARD_MAX_USERS),
    minAvailableRamMb: parseInteger(env.MIN_AVAILABLE_RAM_MB, 900, 64),
    minStorageFreeMb: parseInteger(env.MIN_STORAGE_FREE_MB, 512, 64),
    estimatedBotRamMb: parseInteger(env.ESTIMATED_BOT_RAM_MB, 350, 64),
    maxFailedLogins: parseInteger(env.MAX_FAILED_LOGINS, 5, 1),
    lockoutSeconds: parseInteger(env.LOCKOUT_SECONDS, 300, 30),
    rateLimitWindowMs: parseInteger(env.RATE_LIMIT_WINDOW_MS, 60000, 1000),
    rateLimitMax: parseInteger(env.RATE_LIMIT_MAX, 120, 1),
    authRateLimitMax: parseInteger(env.AUTH_RATE_LIMIT_MAX, 20, 1),
    requestTimeoutMs: parseInteger(env.REQUEST_TIMEOUT_MS, 15000, 1000),
    serverRoot: SERVER_ROOT,
    dataDir,
    logDir,
    instancesRoot,
    dbPath: env.DB_PATH === ':memory:' ? ':memory:' : dbPath,
    logLevel: (env.LOG_LEVEL || 'info').toLowerCase(),
    logBufferSize: parseInteger(env.LOG_BUFFER_SIZE, 300, 10),
    maxSseClients: parseInteger(env.MAX_SSE_CLIENTS, 5, 1),
    botIntegrationMode: safeIntegrationMode,
    enableLiveBotControl: parseBoolean(env.ENABLE_LIVE_BOT_CONTROL, false),
    allowedPm2Processes: parseList(env.ALLOWED_PM2_PROCESSES, ['donixbot-md']),
    pm2ProcessName: env.PM2_PROCESS_NAME || 'donixbot-md',
    protectedBotDir,
    tailscaleHint: env.TAILSCALE_IP || '',
  };
}

module.exports = { loadConfig, SERVER_ROOT, HARD_MAX_USERS };
