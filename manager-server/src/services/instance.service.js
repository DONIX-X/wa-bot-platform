'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { HttpError } = require('../utils/httpError');
const { assertInstanceDirectoriesSafe } = require('../utils/sessionGuard');
const { parsePhoneNumber, maskPhoneNumber } = require('../utils/validators');

function generateMockPairingCode() {
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function buildDefaultInstanceConfig(name) {
  return {
    botName: name,
    commandMode: 'private',
    maxMemoryMb: 350,
    enableCompanionSessions: false,
  };
}

function sanitizeInstanceForResponse(instance) {
  const cfg = instance.config || buildDefaultInstanceConfig(instance.name);
  return {
    id: instance.id,
    ownerId: instance.ownerId,
    ownerUsername: instance.ownerUsername,
    name: instance.name,
    pm2ProcessName: instance.pm2ProcessName,
    status: instance.status,
    pairingStatus: instance.pairingStatus,
    maskedPhone: instance.maskedPhone,
    restartCount: instance.restartCount,
    mode: instance.mode,
    config: {
      botName: cfg.botName,
      commandMode: cfg.commandMode,
      maxMemoryMb: cfg.maxMemoryMb,
      enableCompanionSessions: false,
    },
    launchSpec: {
      sharedBotSource: true,
      duplicatesNodeModules: false,
      processName: instance.pm2ProcessName,
      nodeArgs: `--max-old-space-size=${cfg.maxMemoryMb}`,
      isolatedSession: true,
      envKeys: [
        'SESSION_DIR',
        'DATA_DIR',
        'STORE_FILE',
        'TEMP_DIR',
        'TMP_DIR',
        'INSTANCE_ID',
        'OWNER_ID',
        'IPC_SECRET',
        'BOT_NAME',
        'COMMAND_MODE',
        'ENABLE_COMPANION_SESSIONS',
        'WA_BOT_MANAGED_INSTANCE',
      ],
    },
    createdAt: instance.createdAt,
    updatedAt: instance.updatedAt,
    // Intentionally omit raw filesystem sessionDir/workingDir paths from API responses.
    isolatedSession: true,
  };
}

class InstanceService {
  constructor({ config, repos, pm2Adapter, resourceGuard, logger, eventBus }) {
    this.config = config;
    this.repos = repos;
    this.pm2Adapter = pm2Adapter;
    this.resourceGuard = resourceGuard;
    this.logger = logger;
    this.eventBus = eventBus;
    // Per-instance pairing sessions map: instanceId -> { id, maskedPhone, code, status, expiresAt }
    this.pairingSessions = new Map();
  }

  getDashboardCounts(user) {
    const isAdmin = user.role === 'admin';
    const ownerFilter = isAdmin ? null : user.uid;
    return {
      totalInstances: this.repos.countInstances({ ownerId: ownerFilter }),
      runningInstances: this.repos.countInstances({ ownerId: ownerFilter, status: 'running' }),
      stoppedInstances: this.repos.countInstances({ ownerId: ownerFilter, status: 'stopped' }),
      maxInstances: this.config.maxInstances,
      maxConcurrentInstances: this.config.maxConcurrentInstances,
      ...(isAdmin
        ? {
            totalUsers: this.repos.countUsers(),
            maxUsers: this.config.maxUsers,
          }
        : {}),
    };
  }

  listInstances(user) {
    const ownerFilter = user.role === 'admin' ? null : user.uid;
    const rows = this.repos.listInstances({ ownerId: ownerFilter });
    return {
      summary: this.getDashboardCounts(user),
      instances: rows.map(sanitizeInstanceForResponse),
    };
  }

  createInstance({ name, ownerId = null }, user) {
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2 || cleanName.length > 40) {
      throw new HttpError(400, 'Instance name must be 2 to 40 characters', 'INVALID_INPUT');
    }

    const totalInstances = this.repos.countInstances();
    if (totalInstances >= this.config.maxInstances) {
      throw new HttpError(
        409,
        `Maximum bot instance limit reached (${this.config.maxInstances}).`,
        'INSTANCE_LIMIT_REACHED'
      );
    }

    let targetOwnerId = user.uid;
    if (ownerId !== null && ownerId !== undefined) {
      if (user.role !== 'admin' && Number(ownerId) !== user.uid) {
        throw new HttpError(403, 'Only administrators can assign instances to other users', 'FORBIDDEN');
      }
      const ownerAccount = this.repos.getAccountById(Number(ownerId));
      if (!ownerAccount) {
        throw new HttpError(404, `Owner user ${ownerId} not found`, 'USER_NOT_FOUND');
      }
      targetOwnerId = ownerAccount.id;
    }

    // Limit each user to 1 independent bot instance by default (1 per user across max 5 users).
    const ownerCount = this.repos.countInstances({ ownerId: targetOwnerId });
    if (ownerCount >= 1) {
      throw new HttpError(
        409,
        'This user already owns a bot instance (1 instance per user limit).',
        'OWNER_INSTANCE_LIMIT_REACHED'
      );
    }

    const shortHex = crypto.randomBytes(6).toString('hex');
    const id = `inst_${shortHex}`;
    const pm2ProcessName = `donix-inst-${shortHex}`;
    const workingDir = path.join(this.config.instancesRoot, id);
    const sessionDir = path.join(workingDir, 'session');

    // Double-check generated directories never overlap protected production bot paths.
    assertInstanceDirectoriesSafe(workingDir, sessionDir, this.config.protectedBotDir);

    // Create only isolated metadata/runtime directories. This never reads or copies
    // credentials from, or creates a second session under, the protected bot source.
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.mkdirSync(path.join(workingDir, 'data'), { recursive: true });
    fs.mkdirSync(path.join(workingDir, 'temp'), { recursive: true });
    fs.mkdirSync(path.join(workingDir, 'tmp'), { recursive: true });

    const initialConfig = buildDefaultInstanceConfig(cleanName);
    const created = this.repos.createInstance({
      id,
      ownerId: targetOwnerId,
      name: cleanName,
      pm2ProcessName,
      workingDir,
      sessionDir,
      mode: this.pm2Adapter.mode,
      config: initialConfig,
    });

    this.repos.recordAudit('instance.created', user.username, {
      instanceId: created.id,
      ownerId: targetOwnerId,
      pm2ProcessName,
    });
    this.logger.info('Created isolated bot instance metadata', {
      instanceId: created.id,
      ownerId: targetOwnerId,
      mode: this.pm2Adapter.mode,
    });
    this.eventBus.emit(
      'instance_created',
      { instance: sanitizeInstanceForResponse(created) },
      { ownerId: targetOwnerId }
    );

    return sanitizeInstanceForResponse(created);
  }

  async getInstanceDetails(instance) {
    const processStatus = await this.pm2Adapter.getStatus(instance.pm2ProcessName);
    const pairing = this.getPairingStatus(instance);
    return {
      ...sanitizeInstanceForResponse(instance),
      process: processStatus,
      pairing,
    };
  }

  getInstanceConfig(instance) {
    return sanitizeInstanceForResponse(instance).config;
  }

  updateInstanceConfig(instance, patch, user) {
    const current = instance.config || buildDefaultInstanceConfig(instance.name);
    const next = { ...current, enableCompanionSessions: false };

    if (patch.botName !== undefined) {
      if (typeof patch.botName !== 'string' || patch.botName.trim().length < 2 || patch.botName.trim().length > 40) {
        throw new HttpError(400, 'botName must be 2 to 40 characters', 'INVALID_INPUT');
      }
      next.botName = patch.botName.trim();
    }
    if (patch.commandMode !== undefined) {
      if (!['private', 'public'].includes(patch.commandMode)) {
        throw new HttpError(400, "commandMode must be 'private' or 'public'", 'INVALID_INPUT');
      }
      next.commandMode = patch.commandMode;
    }
    if (patch.maxMemoryMb !== undefined) {
      const mem = Number(patch.maxMemoryMb);
      if (!Number.isInteger(mem) || mem < 128 || mem > 1024) {
        throw new HttpError(400, 'maxMemoryMb must be an integer between 128 and 1024', 'INVALID_INPUT');
      }
      next.maxMemoryMb = mem;
    }

    const updated = this.repos.updateInstance(instance.id, {
      configJson: JSON.stringify(next),
    });
    this.repos.recordAudit('instance.config_updated', user.username, {
      instanceId: instance.id,
      updatedKeys: Object.keys(patch),
    });
    return sanitizeInstanceForResponse(updated).config;
  }

  deleteInstance(instance, user) {
    if (instance.status === 'running') {
      throw new HttpError(
        409,
        'Stop the bot instance before deleting it',
        'INSTANCE_RUNNING'
      );
    }

    this.pairingSessions.delete(instance.id);
    this.repos.deleteInstance(instance.id);
    this.repos.recordAudit('instance.deleted', user.username, {
      instanceId: instance.id,
      ownerId: instance.ownerId,
    });
    this.eventBus.emit(
      'instance_deleted',
      { instanceId: instance.id },
      { ownerId: instance.ownerId }
    );
    return { deleted: true, instanceId: instance.id };
  }

  _getActivePairing(instanceId) {
    const entry = this.pairingSessions.get(instanceId);
    if (!entry) return null;
    if (Date.now() >= Date.parse(entry.expiresAt)) {
      this.pairingSessions.delete(instanceId);
      return null;
    }
    return entry;
  }

  getPairingStatus(instance) {
    const session = this._getActivePairing(instance.id);
    return {
      instanceId: instance.id,
      adapter: this.config.botIntegrationMode === 'mock' ? 'mock' : 'disabled',
      livePairingSupported: false,
      status: session ? session.status : instance.pairingStatus,
      active: Boolean(session),
      maskedPhone: session ? session.maskedPhone : instance.maskedPhone,
      expiresAt: session ? session.expiresAt : null,
      simulated: this.config.botIntegrationMode === 'mock',
      note:
        this.config.botIntegrationMode === 'mock'
          ? 'Mock pairing session isolated to this instance. Pairing never auto-deploys the bot.'
          : 'Live pairing requires bot-side IPC support documented in docs/donix-multi-instance.md.',
    };
  }

  requestPairing(instance, rawPhoneNumber, user) {
    const cleaned = parsePhoneNumber(rawPhoneNumber);

    if (this.config.botIntegrationMode !== 'mock') {
      throw new HttpError(
        501,
        'Live WhatsApp pairing requires the documented DONIX MD multi-instance changes; refusing to touch session files.',
        'PAIRING_BRIDGE_NOT_CONFIGURED'
      );
    }

    const now = Date.now();
    const maskedPhone = maskPhoneNumber(cleaned);
    const session = {
      id: crypto.randomBytes(6).toString('hex'),
      instanceId: instance.id,
      maskedPhone,
      code: generateMockPairingCode(),
      status: 'pending_confirmation',
      simulated: true,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 120 * 1000).toISOString(),
    };

    this.pairingSessions.set(instance.id, session);
    // Pairing does NOT automatically deploy the bot!
    this.repos.updateInstance(instance.id, {
      pairingStatus: 'pending_confirmation',
      maskedPhone,
    });
    this.repos.recordAudit('instance.pair_requested', user.username, {
      instanceId: instance.id,
      maskedPhone,
      simulated: true,
    });
    this.eventBus.emit(
      'pairing_status',
      { instanceId: instance.id, status: session.status, maskedPhone, simulated: true },
      { ownerId: instance.ownerId }
    );

    return { ...session };
  }

  async deployInstance(instance, user) {
    if (instance.status !== 'running') {
      this.resourceGuard.assertCanDeploy(instance);
    }

    const proc = await this.pm2Adapter.deploy(instance.pm2ProcessName);
    const updated = this.repos.updateInstance(instance.id, { status: 'running' });
    const record = this.repos.recordDeployment({
      instanceId: instance.id,
      action: 'deploy',
      processName: instance.pm2ProcessName,
      mode: this.pm2Adapter.mode,
      status: 'completed',
      requestedBy: user.username,
      summary: `Deployed instance ${instance.id} in ${this.pm2Adapter.mode} mode`,
    });
    this.repos.recordAudit('instance.deploy', user.username, {
      instanceId: instance.id,
      mode: this.pm2Adapter.mode,
    });
    this.resourceGuard.captureSnapshot();
    this.eventBus.emit(
      'deployment_update',
      { instanceId: instance.id, action: 'deploy', status: 'running' },
      { ownerId: instance.ownerId }
    );

    return { instance: sanitizeInstanceForResponse(updated), process: proc, deployment: record };
  }

  async stopInstance(instance, user) {
    const proc = await this.pm2Adapter.stop(instance.pm2ProcessName);
    const updated = this.repos.updateInstance(instance.id, { status: 'stopped' });
    const record = this.repos.recordDeployment({
      instanceId: instance.id,
      action: 'stop',
      processName: instance.pm2ProcessName,
      mode: this.pm2Adapter.mode,
      status: 'completed',
      requestedBy: user.username,
      summary: `Stopped instance ${instance.id} in ${this.pm2Adapter.mode} mode`,
    });
    this.repos.recordAudit('instance.stop', user.username, {
      instanceId: instance.id,
      mode: this.pm2Adapter.mode,
    });
    this.resourceGuard.captureSnapshot();
    this.eventBus.emit(
      'deployment_update',
      { instanceId: instance.id, action: 'stop', status: 'stopped' },
      { ownerId: instance.ownerId }
    );

    return { instance: sanitizeInstanceForResponse(updated), process: proc, deployment: record };
  }

  async restartInstance(instance, user) {
    if (instance.status !== 'running') {
      this.resourceGuard.assertCanDeploy(instance);
    }

    const proc = await this.pm2Adapter.restart(instance.pm2ProcessName);
    const updated = this.repos.updateInstance(instance.id, {
      status: 'running',
      restartCount: instance.restartCount + 1,
    });
    const record = this.repos.recordDeployment({
      instanceId: instance.id,
      action: 'restart',
      processName: instance.pm2ProcessName,
      mode: this.pm2Adapter.mode,
      status: 'completed',
      requestedBy: user.username,
      summary: `Restarted instance ${instance.id} in ${this.pm2Adapter.mode} mode`,
    });
    this.repos.recordAudit('instance.restart', user.username, {
      instanceId: instance.id,
      mode: this.pm2Adapter.mode,
    });
    this.resourceGuard.captureSnapshot();
    this.eventBus.emit(
      'deployment_update',
      { instanceId: instance.id, action: 'restart', status: 'running' },
      { ownerId: instance.ownerId }
    );

    return { instance: sanitizeInstanceForResponse(updated), process: proc, deployment: record };
  }

  async getInstanceLogs(instance, limit = 100) {
    const entries = await this.pm2Adapter.getLogs(instance.pm2ProcessName, limit);
    return { instanceId: instance.id, count: entries.length, entries };
  }

  async shutdownAll() {
    if (this.pm2Adapter.mode === 'mock') {
      await this.pm2Adapter.shutdownAll();
      const running = this.repos.listInstances().filter((inst) => inst.status === 'running');
      for (const inst of running) {
        this.repos.updateInstance(inst.id, { status: 'stopped' });
      }
    }
  }
}

module.exports = { InstanceService, sanitizeInstanceForResponse };
