'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const INSTANCE_NAME_REGEX = /^donix-inst-[a-f0-9]{12}$/;

function deriveIpcSecret(jwtSecret, instanceId, ownerId) {
  if (!jwtSecret || String(jwtSecret).length < 32) {
    throw new Error('JWT_SECRET is required to derive per-instance IPC secrets.');
  }
  return crypto.createHmac('sha256', String(jwtSecret))
    .update(`wa-bot-ipc:${instanceId}:${ownerId}`)
    .digest('hex');
}

function normalizeAbsolute(value, label) {
  if (!value || typeof value !== 'string') throw new Error(`Missing ${label}.`);
  const resolved = path.resolve(value);
  if (!path.isAbsolute(resolved)) throw new Error(`Invalid absolute ${label}.`);
  return resolved;
}

function buildEcosystemApps({
  botSource,
  runtimeRoot,
  jwtSecret,
  instances,
  portBase = 41000,
}) {
  const sourceDir = normalizeAbsolute(botSource, 'BOT_SOURCE_DIR');
  const runtimeDir = normalizeAbsolute(runtimeRoot, 'INSTANCES_ROOT');
  if (!Array.isArray(instances) || instances.length < 1 || instances.length > 5) {
    throw new Error('Instances must contain between 1 and 5 entries.');
  }

  const names = new Set();
  const ids = new Set();
  const dirs = new Set();
  const apps = [];

  for (const instance of instances) {
    const required = ['id', 'ownerId', 'pm2ProcessName'];
    for (const key of required) {
      if (!instance[key]) throw new Error(`Missing instance ${key}.`);
    }
    if (!INSTANCE_NAME_REGEX.test(instance.pm2ProcessName)) {
      throw new Error(`Invalid PM2 process name: ${instance.pm2ProcessName}`);
    }
    if (names.has(instance.pm2ProcessName) || ids.has(instance.id)) {
      throw new Error('Duplicate instance ID or PM2 process name.');
    }

    const workingDir = path.resolve(instance.workingDir || path.join(runtimeDir, instance.id));
    const sessionDir = path.resolve(instance.sessionDir || path.join(workingDir, 'session'));
    const dataDir = path.resolve(instance.dataDir || path.join(workingDir, 'data'));
    const storeFile = path.resolve(instance.storeFile || path.join(workingDir, 'baileys_store.json'));
    const tempDir = path.resolve(instance.tempDir || path.join(workingDir, 'temp'));
    const tmpDir = path.resolve(instance.tmpDir || path.join(workingDir, 'tmp'));
    const paths = [workingDir, sessionDir, dataDir, storeFile, tempDir, tmpDir];

    for (const candidate of paths) {
      if (candidate === sourceDir || candidate.startsWith(`${sourceDir}${path.sep}`)) {
        throw new Error(`Instance path overlaps immutable bot source: ${instance.id}`);
      }
    }
    for (const candidate of dirs) {
      if (workingDir === candidate || workingDir.startsWith(`${candidate}${path.sep}`) ||
          candidate.startsWith(`${workingDir}${path.sep}`)) {
        throw new Error(`Instance working directories overlap: ${instance.id}`);
      }
    }
    dirs.add(workingDir);

    const indexFile = path.join(sourceDir, 'index.js');
    if (!fs.existsSync(indexFile)) throw new Error('Immutable bot source index.js is missing.');

    names.add(instance.pm2ProcessName);
    ids.add(instance.id);
    apps.push({
      name: instance.pm2ProcessName,
      script: indexFile,
      cwd: workingDir,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      kill_timeout: 5000,
      max_memory_restart: `${instance.maxMemoryMb || 350}M`,
      node_args: `--max-old-space-size=${instance.maxMemoryMb || 350}`,
      env: {
        NODE_ENV: 'production',
        WA_BOT_MANAGED_INSTANCE: 'true',
        INSTANCE_ID: instance.id,
        OWNER_ID: String(instance.ownerId),
        SESSION_DIR: sessionDir,
        DATA_DIR: dataDir,
        STORE_FILE: storeFile,
        TEMP_DIR: tempDir,
        TMP_DIR: tmpDir,
        IPC_SECRET: deriveIpcSecret(jwtSecret, instance.id, instance.ownerId),
        ENABLE_COMPANION_SESSIONS: 'false',
        WA_BOT_IPC_ENABLED: 'true',
        WA_BOT_IPC_PORT: String(portBase + apps.length),
        BOT_NAME: String(instance.botName || 'Donix Bot MD'),
        COMMAND_MODE: String(instance.commandMode || 'private'),
      },
    });
  }
  return apps;
}

function renderEcosystem(apps) {
  return `'use strict';\n\nmodule.exports = ${JSON.stringify({ apps }, null, 2)};\n`;
}

function writeGeneratedEcosystem(outputFile, apps) {
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, renderEcosystem(apps), 'utf8');
  fs.chmodSync(outputFile, 0o600);
  return outputFile;
}

module.exports = {
  buildEcosystemApps,
  renderEcosystem,
  writeGeneratedEcosystem,
  deriveIpcSecret,
};
