'use strict';

const MIGRATIONS = [
  {
    version: 1,
    name: 'initial_manager_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS manager_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        is_active INTEGER NOT NULL DEFAULT 1,
        failed_login_count INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS auth_sessions (
        jti TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL,
        client_ip TEXT,
        user_agent TEXT,
        issued_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        FOREIGN KEY (account_id) REFERENCES manager_accounts(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);

      CREATE TABLE IF NOT EXISTS deployment_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        process_name TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        requested_by TEXT NOT NULL,
        summary TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS connection_metadata (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_label TEXT NOT NULL,
        connection_type TEXT NOT NULL,
        remote_address TEXT,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        details_json TEXT,
        created_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'multi_user_instances_and_resources',
    sql: `
      CREATE TABLE IF NOT EXISTS bot_instances (
        id TEXT PRIMARY KEY,
        owner_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        pm2_process_name TEXT NOT NULL UNIQUE,
        working_dir TEXT NOT NULL UNIQUE,
        session_dir TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'stopped',
        pairing_status TEXT NOT NULL DEFAULT 'unpaired',
        masked_phone TEXT,
        restart_count INTEGER NOT NULL DEFAULT 0,
        mode TEXT NOT NULL DEFAULT 'mock',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES manager_accounts(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_bot_instances_owner_id ON bot_instances(owner_id);

      CREATE TABLE IF NOT EXISTS resource_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        total_ram_mb REAL NOT NULL,
        available_ram_mb REAL NOT NULL,
        used_ram_percent REAL NOT NULL,
        cpu_percent REAL NOT NULL,
        storage_free_mb REAL,
        active_instances INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      ALTER TABLE deployment_history ADD COLUMN instance_id TEXT;
    `,
  },
  {
    version: 3,
    name: 'instance_config_json',
    sql: `
      ALTER TABLE bot_instances ADD COLUMN config_json TEXT;
    `,
  },
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const getApplied = db.prepare('SELECT version FROM schema_migrations WHERE version = ?');
  const markApplied = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  );

  for (const migration of MIGRATIONS) {
    const existing = getApplied.get(migration.version);
    if (existing) continue;
    db.exec('BEGIN;');
    try {
      db.exec(migration.sql);
      markApplied.run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

module.exports = { runMigrations, MIGRATIONS };
