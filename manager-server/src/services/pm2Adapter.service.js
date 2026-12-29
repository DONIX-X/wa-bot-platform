'use strict';

const { execFile } = require('node:child_process');
const { HttpError } = require('../utils/httpError');

const ALLOWED_ACTIONS = new Set(['start', 'stop', 'restart', 'status', 'logs']);
const FORBIDDEN_ACTIONS = new Set(['resurrect', 'delete', 'kill', 'flush', 'reset', 'save']);
const INSTANCE_PM2_NAME_REGEX = /^donix-inst-[a-f0-9]{12}$/;

function assertProcessAllowed(processName, allowedList) {
  if (!processName || typeof processName !== 'string') {
    throw new HttpError(400, 'PM2 process name is required', 'INVALID_PROCESS');
  }
  const matchesDynamic = INSTANCE_PM2_NAME_REGEX.test(processName);
  const inStaticList = Array.isArray(allowedList) && allowedList.includes(processName);
  if (!matchesDynamic && !inStaticList) {
    throw new HttpError(
      403,
      `Process '${processName}' is not permitted by PM2 allowlist`,
      'PROCESS_NOT_ALLOWED'
    );
  }
}

function assertActionAllowed(action) {
  if (FORBIDDEN_ACTIONS.has(action)) {
    throw new HttpError(403, `PM2 action '${action}' is forbidden`, 'ACTION_FORBIDDEN');
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new HttpError(400, `Unsupported PM2 action '${action}'`, 'INVALID_ACTION');
  }
}

class MockPm2Adapter {
  constructor({ config }) {
    this.mode = 'mock';
    this.config = config;
    // Independent per-process state map: processName -> { status, startedAt, restarts, logs[] }
    this.processes = new Map();
  }

  _getRecord(processName) {
    if (!this.processes.has(processName)) {
      this.processes.set(processName, {
        status: 'stopped',
        startedAt: null,
        restarts: 0,
        logs: [],
      });
    }
    return this.processes.get(processName);
  }

  _pushLog(processName, level, message) {
    const rec = this._getRecord(processName);
    rec.logs.push({
      timestamp: new Date().toISOString(),
      source: 'mock-pm2',
      processName,
      level,
      message,
    });
    if (rec.logs.length > 200) {
      rec.logs.shift();
    }
  }

  _validate(processName, action) {
    assertActionAllowed(action);
    assertProcessAllowed(processName, this.config.allowedPm2Processes);
  }

  async getStatus(processName = this.config.pm2ProcessName) {
    this._validate(processName, 'status');
    const rec = this._getRecord(processName);
    const uptimeSeconds =
      rec.status === 'online' && rec.startedAt
        ? Math.floor((Date.now() - Date.parse(rec.startedAt)) / 1000)
        : 0;
    return {
      mode: this.mode,
      processName,
      status: rec.status,
      pid: null,
      memoryMb: rec.status === 'online' ? 142.5 : 0,
      cpuPercent: rec.status === 'online' ? 1.2 : 0,
      restarts: rec.restarts,
      uptimeSeconds,
      simulated: true,
    };
  }

  async deploy(processName = this.config.pm2ProcessName) {
    this._validate(processName, 'start');
    const rec = this._getRecord(processName);
    rec.status = 'online';
    rec.startedAt = new Date().toISOString();
    this._pushLog(processName, 'info', `[mock-pm2] deploy/start simulated for ${processName}`);
    return this.getStatus(processName);
  }

  async stop(processName = this.config.pm2ProcessName) {
    this._validate(processName, 'stop');
    const rec = this._getRecord(processName);
    rec.status = 'stopped';
    rec.startedAt = null;
    this._pushLog(processName, 'info', `[mock-pm2] stop simulated for ${processName}`);
    return this.getStatus(processName);
  }

  async restart(processName = this.config.pm2ProcessName) {
    this._validate(processName, 'restart');
    const rec = this._getRecord(processName);
    rec.status = 'online';
    rec.startedAt = new Date().toISOString();
    rec.restarts += 1;
    this._pushLog(processName, 'info', `[mock-pm2] restart simulated for ${processName}`);
    return this.getStatus(processName);
  }

  async getLogs(processName = this.config.pm2ProcessName, lines = 100) {
    this._validate(processName, 'logs');
    const rec = this._getRecord(processName);
    const maxLines = Math.max(1, Math.min(Number(lines) || 100, 200));
    return rec.logs.slice(-maxLines);
  }

  async shutdownAll() {
    for (const [processName, rec] of this.processes.entries()) {
      if (rec.status === 'online') {
        rec.status = 'stopped';
        rec.startedAt = null;
        this._pushLog(processName, 'info', `[mock-pm2] graceful shutdown for ${processName}`);
      }
    }
  }
}

class Pm2CliAdapter {
  constructor({ config, execFileImpl = execFile }) {
    this.mode = 'pm2';
    this.config = config;
    this.execFileImpl = execFileImpl;
  }

  _runPm2(args) {
    return new Promise((resolve, reject) => {
      this.execFileImpl(
        'pm2',
        args,
        { shell: false, timeout: 10000, maxBuffer: 512 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            return reject(
              new HttpError(502, `PM2 command failed: ${stderr || err.message}`, 'PM2_ERROR')
            );
          }
          return resolve(String(stdout || ''));
        }
      );
    });
  }

  _validate(processName, action) {
    if (!this.config.enableLiveBotControl) {
      throw new HttpError(
        403,
        'Live PM2 control is disabled. Set ENABLE_LIVE_BOT_CONTROL=true explicitly.',
        'LIVE_CONTROL_DISABLED'
      );
    }
    assertActionAllowed(action);
    assertProcessAllowed(processName, this.config.allowedPm2Processes);
  }

  async getStatus(processName = this.config.pm2ProcessName) {
    assertProcessAllowed(processName, this.config.allowedPm2Processes);
    const out = await this._runPm2(['jlist']);
    let list = [];
    try {
      list = JSON.parse(out);
    } catch {
      throw new HttpError(502, 'Unexpected PM2 jlist output', 'PM2_ERROR');
    }
    const proc = list.find((item) => item && item.name === processName);
    if (!proc) {
      return {
        mode: this.mode,
        processName,
        status: 'not_found',
        pid: null,
        memoryMb: 0,
        cpuPercent: 0,
        restarts: 0,
        uptimeSeconds: 0,
        simulated: false,
      };
    }
    const env = proc.pm2_env || {};
    return {
      mode: this.mode,
      processName,
      status: env.status || 'unknown',
      pid: proc.pid || null,
      memoryMb: proc.monit ? Math.round((proc.monit.memory / (1024 * 1024)) * 100) / 100 : 0,
      cpuPercent: proc.monit ? proc.monit.cpu : 0,
      restarts: env.restart_time || 0,
      uptimeSeconds: env.pm_uptime ? Math.floor((Date.now() - env.pm_uptime) / 1000) : 0,
      simulated: false,
    };
  }

  async deploy(processName) {
    this._validate(processName, 'start');
    await this._runPm2(['start', processName]);
    return this.getStatus(processName);
  }

  async stop(processName) {
    this._validate(processName, 'stop');
    await this._runPm2(['stop', processName]);
    return this.getStatus(processName);
  }

  async restart(processName) {
    this._validate(processName, 'restart');
    await this._runPm2(['restart', processName]);
    return this.getStatus(processName);
  }

  async getLogs(processName, lines = 100) {
    this._validate(processName, 'logs');
    const safeLines = Math.max(1, Math.min(Number(lines) || 100, 200));
    const raw = await this._runPm2(['logs', processName, '--lines', String(safeLines), '--nostream']);
    return raw
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-safeLines)
      .map((line) => ({
        timestamp: new Date().toISOString(),
        source: 'pm2',
        processName,
        level: 'info',
        message: line.slice(0, 500),
      }));
  }

  async shutdownAll() {
    // Live mode never kills external PM2 processes automatically on manager shutdown.
  }
}

function createPm2Adapter({ config }) {
  if (config.botIntegrationMode === 'pm2' && config.enableLiveBotControl) {
    return new Pm2CliAdapter({ config });
  }
  return new MockPm2Adapter({ config });
}

module.exports = {
  MockPm2Adapter,
  Pm2CliAdapter,
  createPm2Adapter,
  ALLOWED_ACTIONS,
  FORBIDDEN_ACTIONS,
  INSTANCE_PM2_NAME_REGEX,
  assertProcessAllowed,
  assertActionAllowed,
};
