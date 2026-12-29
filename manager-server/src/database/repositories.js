'use strict';

const { redact } = require('../utils/redact');

const MAX_AUDIT_ROWS = 500;
const MAX_DEPLOYMENT_ROWS = 300;
const MAX_CONNECTION_ROWS = 50;
const MAX_RESOURCE_SNAPSHOTS = 240;

const DEFAULT_SETTINGS = {
  botLabel: 'WA BOT',
  metricsPollIntervalSec: 10,
  logRetentionLines: 300,
  notifyOnCrash: true,
};

function mapInstanceRow(row) {
  if (!row) return null;
  let config = null;
  if (row.config_json) {
    try {
      config = JSON.parse(row.config_json);
    } catch {
      config = null;
    }
  }
  return {
    id: row.id,
    ownerId: row.owner_id,
    ownerUsername: row.owner_username || undefined,
    name: row.name,
    pm2ProcessName: row.pm2_process_name,
    workingDir: row.working_dir,
    sessionDir: row.session_dir,
    status: row.status,
    pairingStatus: row.pairing_status,
    maskedPhone: row.masked_phone || null,
    restartCount: row.restart_count,
    mode: row.mode,
    config,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapUserRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    isActive: row.is_active === 1,
    lastLoginAt: row.last_login_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    instanceCount: row.instance_count !== undefined ? row.instance_count : undefined,
  };
}

class ManagerRepositories {
  constructor(db) {
    this.db = db;
    this._seedDefaultSettings();
  }

  _seedDefaultSettings() {
    const now = new Date().toISOString();
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
    );
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      insert.run(key, JSON.stringify(value), now);
    }
  }

  // --- Manager / User accounts ---
  upsertManagerAccount({ username, passwordHash, role = 'admin' }) {
    if (!username || !passwordHash || !passwordHash.startsWith('scrypt$')) {
      return null;
    }
    const now = new Date().toISOString();
    const existing = this.getAccountByUsername(username);
    if (existing) {
      this.db
        .prepare(
          `UPDATE manager_accounts
           SET password_hash = ?, role = ?, is_active = 1, updated_at = ?
           WHERE id = ?`
        )
        .run(passwordHash, role, now, existing.id);
      return this.getAccountByUsername(username);
    }
    this.db
      .prepare(
        `INSERT INTO manager_accounts
         (username, password_hash, role, is_active, failed_login_count, created_at, updated_at)
         VALUES (?, ?, ?, 1, 0, ?, ?)`
      )
      .run(username, passwordHash, role, now, now);
    return this.getAccountByUsername(username);
  }

  createUserAccount({ username, passwordHash, role = 'user' }) {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO manager_accounts
         (username, password_hash, role, is_active, failed_login_count, created_at, updated_at)
         VALUES (?, ?, ?, 1, 0, ?, ?)`
      )
      .run(username, passwordHash, role, now, now);
    return mapUserRow(this.getAccountById(res.lastInsertRowid));
  }

  getAccountById(id) {
    return (
      this.db.prepare('SELECT * FROM manager_accounts WHERE id = ?').get(Number(id)) || null
    );
  }

  getAccountByUsername(username) {
    return (
      this.db
        .prepare('SELECT * FROM manager_accounts WHERE username = ?')
        .get(String(username)) || null
    );
  }

  listUsers() {
    return this.db
      .prepare(
        `SELECT u.id, u.username, u.role, u.is_active, u.last_login_at, u.created_at, u.updated_at,
                COUNT(b.id) AS instance_count
         FROM manager_accounts u
         LEFT JOIN bot_instances b ON b.owner_id = u.id
         GROUP BY u.id
         ORDER BY u.id ASC`
      )
      .all()
      .map(mapUserRow);
  }

  countUsers() {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM manager_accounts').get();
    return row ? row.cnt : 0;
  }

  countAdmins() {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM manager_accounts WHERE role = 'admin' AND is_active = 1")
      .get();
    return row ? row.cnt : 0;
  }

  deleteUserById(id) {
    const res = this.db.prepare('DELETE FROM manager_accounts WHERE id = ?').run(Number(id));
    return res.changes > 0;
  }

  recordLoginSuccess(accountId) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE manager_accounts
         SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(now, now, accountId);
  }

  recordLoginFailure(accountId, maxFailedLogins = 5, lockoutSeconds = 300) {
    const row = this.db
      .prepare('SELECT failed_login_count FROM manager_accounts WHERE id = ?')
      .get(accountId);
    const nextCount = (row ? row.failed_login_count : 0) + 1;
    const lockedUntil =
      nextCount >= maxFailedLogins
        ? new Date(Date.now() + lockoutSeconds * 1000).toISOString()
        : null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE manager_accounts
         SET failed_login_count = ?, locked_until = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextCount, lockedUntil, now, accountId);
    return { failedLoginCount: nextCount, lockedUntil };
  }

  // --- Auth sessions (manager metadata only) ---
  createAuthSession({ jti, accountId, clientIp = null, userAgent = null, expiresAt }) {
    this.pruneExpiredSessions();
    this.db
      .prepare(
        `INSERT INTO auth_sessions (jti, account_id, client_ip, user_agent, issued_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        jti,
        accountId,
        clientIp ? String(clientIp).slice(0, 64) : null,
        userAgent ? String(userAgent).slice(0, 160) : null,
        new Date().toISOString(),
        expiresAt
      );
  }

  getAuthSession(jti) {
    return (
      this.db.prepare('SELECT * FROM auth_sessions WHERE jti = ?').get(String(jti)) || null
    );
  }

  revokeAuthSession(jti) {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE auth_sessions SET revoked_at = ? WHERE jti = ? AND revoked_at IS NULL')
      .run(now, String(jti));
  }

  revokeSessionsForAccount(accountId) {
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE auth_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL')
      .run(now, Number(accountId));
  }

  countActiveSessions() {
    const now = new Date().toISOString();
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > ?'
      )
      .get(now);
    return row ? row.cnt : 0;
  }

  pruneExpiredSessions() {
    const now = new Date().toISOString();
    this.db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?').run(now);
  }

  // --- Bot instances ---
  createInstance({ id, ownerId, name, pm2ProcessName, workingDir, sessionDir, mode = 'mock', config = null }) {
    const now = new Date().toISOString();
    const configJson = config ? JSON.stringify(config) : null;
    this.db
      .prepare(
        `INSERT INTO bot_instances
         (id, owner_id, name, pm2_process_name, working_dir, session_dir, status, pairing_status, mode, config_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'stopped', 'unpaired', ?, ?, ?, ?)`
      )
      .run(id, Number(ownerId), name, pm2ProcessName, workingDir, sessionDir, mode, configJson, now, now);
    return this.getInstanceById(id);
  }

  getInstanceById(id) {
    const row = this.db
      .prepare(
        `SELECT b.*, u.username AS owner_username
         FROM bot_instances b
         JOIN manager_accounts u ON u.id = b.owner_id
         WHERE b.id = ?`
      )
      .get(String(id));
    return mapInstanceRow(row);
  }

  listInstances({ ownerId = null } = {}) {
    if (ownerId !== null && ownerId !== undefined) {
      return this.db
        .prepare(
          `SELECT b.*, u.username AS owner_username
           FROM bot_instances b
           JOIN manager_accounts u ON u.id = b.owner_id
           WHERE b.owner_id = ?
           ORDER BY b.created_at ASC`
        )
        .all(Number(ownerId))
        .map(mapInstanceRow);
    }
    return this.db
      .prepare(
        `SELECT b.*, u.username AS owner_username
         FROM bot_instances b
         JOIN manager_accounts u ON u.id = b.owner_id
         ORDER BY b.created_at ASC`
      )
      .all()
      .map(mapInstanceRow);
  }

  countInstances({ ownerId = null, status = null } = {}) {
    const conditions = [];
    const params = [];
    if (ownerId !== null && ownerId !== undefined) {
      conditions.push('owner_id = ?');
      params.push(Number(ownerId));
    }
    if (status) {
      conditions.push('status = ?');
      params.push(String(status));
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM bot_instances ${where}`)
      .get(...params);
    return row ? row.cnt : 0;
  }

  updateInstance(id, patch) {
    const allowed = {
      status: 'status',
      pairingStatus: 'pairing_status',
      maskedPhone: 'masked_phone',
      restartCount: 'restart_count',
      name: 'name',
      configJson: 'config_json',
    };
    const sets = [];
    const params = [];
    for (const [key, column] of Object.entries(allowed)) {
      if (patch[key] !== undefined) {
        sets.push(`${column} = ?`);
        params.push(patch[key]);
      }
    }
    if (sets.length === 0) return this.getInstanceById(id);
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(String(id));
    this.db.prepare(`UPDATE bot_instances SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getInstanceById(id);
  }

  deleteInstance(id) {
    const res = this.db.prepare('DELETE FROM bot_instances WHERE id = ?').run(String(id));
    return res.changes > 0;
  }

  // --- Deployment history ---
  recordDeployment({ instanceId = null, action, processName, mode, status, requestedBy, summary = null }) {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `INSERT INTO deployment_history
         (instance_id, action, process_name, mode, status, requested_by, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(instanceId, action, processName, mode, status, requestedBy, summary, now);
    this._pruneTable('deployment_history', MAX_DEPLOYMENT_ROWS);
    return this.db
      .prepare('SELECT * FROM deployment_history WHERE id = ?')
      .get(res.lastInsertRowid);
  }

  getDeploymentHistory({ instanceId = null, limit = 50 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 50, MAX_DEPLOYMENT_ROWS));
    if (instanceId) {
      return this.db
        .prepare('SELECT * FROM deployment_history WHERE instance_id = ? ORDER BY id DESC LIMIT ?')
        .all(String(instanceId), safeLimit);
    }
    return this.db
      .prepare('SELECT * FROM deployment_history ORDER BY id DESC LIMIT ?')
      .all(safeLimit);
  }

  // --- Resource monitoring snapshots ---
  recordResourceSnapshot({ totalRamMb, availableRamMb, usedRamPercent, cpuPercent, storageFreeMb, activeInstances }) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO resource_snapshots
         (total_ram_mb, available_ram_mb, used_ram_percent, cpu_percent, storage_free_mb, active_instances, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(totalRamMb, availableRamMb, usedRamPercent, cpuPercent, storageFreeMb, activeInstances, now);
    this._pruneTable('resource_snapshots', MAX_RESOURCE_SNAPSHOTS);
  }

  getResourceSnapshots(limit = 30) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 30, MAX_RESOURCE_SNAPSHOTS));
    return this.db
      .prepare('SELECT * FROM resource_snapshots ORDER BY id DESC LIMIT ?')
      .all(safeLimit);
  }

  // --- App settings ---
  getSettings() {
    const rows = this.db.prepare('SELECT key, value_json, updated_at FROM app_settings').all();
    const result = { ...DEFAULT_SETTINGS };
    let latestUpdate = null;
    for (const row of rows) {
      try {
        result[row.key] = JSON.parse(row.value_json);
      } catch {
        // Ignore malformed setting rows
      }
      if (!latestUpdate || row.updated_at > latestUpdate) {
        latestUpdate = row.updated_at;
      }
    }
    return { ...result, updatedAt: latestUpdate };
  }

  updateSettings(patch) {
    const now = new Date().toISOString();
    const upsert = this.db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    );
    this.db.exec('BEGIN;');
    try {
      for (const [key, value] of Object.entries(patch)) {
        upsert.run(key, JSON.stringify(value), now);
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
    return this.getSettings();
  }

  // --- Connection metadata ---
  recordConnection({ clientLabel, connectionType, remoteAddress = null }) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO connection_metadata (client_label, connection_type, remote_address, last_seen_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(
        String(clientLabel).slice(0, 80),
        String(connectionType).slice(0, 32),
        remoteAddress ? String(remoteAddress).slice(0, 64) : null,
        now
      );
    this._pruneTable('connection_metadata', MAX_CONNECTION_ROWS);
  }

  getRecentConnections(limit = 10) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 10, MAX_CONNECTION_ROWS));
    return this.db
      .prepare('SELECT * FROM connection_metadata ORDER BY id DESC LIMIT ?')
      .all(safeLimit);
  }

  // --- Audit events (redacted) ---
  recordAudit(eventType, actor = 'system', details = undefined) {
    const now = new Date().toISOString();
    const detailsJson = details !== undefined ? JSON.stringify(redact(details)) : null;
    this.db
      .prepare(
        'INSERT INTO audit_events (event_type, actor, details_json, created_at) VALUES (?, ?, ?, ?)'
      )
      .run(eventType, actor, detailsJson, now);
    this._pruneTable('audit_events', MAX_AUDIT_ROWS);
  }

  getAuditEvents(limit = 50) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 50, MAX_AUDIT_ROWS));
    return this.db
      .prepare('SELECT id, event_type, actor, details_json, created_at FROM audit_events ORDER BY id DESC LIMIT ?')
      .all(safeLimit)
      .map((row) => ({
        id: row.id,
        eventType: row.event_type,
        actor: row.actor,
        details: row.details_json ? JSON.parse(row.details_json) : null,
        createdAt: row.created_at,
      }));
  }

  getSchemaVersion() {
    const row = this.db
      .prepare('SELECT MAX(version) AS version FROM schema_migrations')
      .get();
    return row && row.version ? row.version : 0;
  }

  _pruneTable(tableName, maxRows) {
    this.db
      .prepare(
        `DELETE FROM ${tableName}
         WHERE id NOT IN (SELECT id FROM ${tableName} ORDER BY id DESC LIMIT ?)`
      )
      .run(maxRows);
  }
}

module.exports = { ManagerRepositories, DEFAULT_SETTINGS };
