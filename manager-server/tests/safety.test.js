'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const { loadConfig } = require('../src/config/env');
const { openDatabase } = require('../src/database/db');
const { ManagerRepositories } = require('../src/database/repositories');
const { isInsideProtectedBotPath } = require('../src/utils/sessionGuard');
const { redact } = require('../src/utils/redact');
const {
  Pm2CliAdapter,
  assertActionAllowed,
  assertProcessAllowed,
} = require('../src/services/pm2Adapter.service');
const { MockBotAdapter } = require('../src/services/botAdapter.service');
const { BotIpcClient, deriveBotIpcSecret } = require('../src/services/botIpc.service');

describe('Safety, Session Guard, SQLite Persistence, and PM2 Restrictions', () => {
  test('sessionGuard detects protected bot and session paths', () => {
    const protectedDir = 'E:\\Projects\\WA projects\\WA BOT app\\temp\\DonixBot-MD-deploy';
    assert.equal(isInsideProtectedBotPath(protectedDir, protectedDir), true);
    assert.equal(isInsideProtectedBotPath(path.join(protectedDir, 'session', 'creds.json'), protectedDir), true);
    assert.equal(isInsideProtectedBotPath('C:\\tmp\\my\\session\\file.json', protectedDir), true);
    assert.equal(isInsideProtectedBotPath('C:\\tmp\\baileys_store.json', protectedDir), true);
    assert.equal(isInsideProtectedBotPath('C:\\tmp\\manager-data\\manager.sqlite', protectedDir), false);
  });

  test('loadConfig refuses DB_PATH, DATA_DIR, or LOG_DIR inside protected bot directory', () => {
    assert.throws(() =>
      loadConfig({
        skipDotenv: true,
        env: {
          BOT_DIR: 'E:\\fake\\DonixBot-MD-deploy',
          DB_PATH: 'E:\\fake\\DonixBot-MD-deploy\\session\\manager.sqlite',
        },
      })
    );
    assert.throws(() =>
      loadConfig({
        skipDotenv: true,
        env: {
          BOT_DIR: 'E:\\fake\\DonixBot-MD-deploy',
          DATA_DIR: 'E:\\fake\\DonixBot-MD-deploy\\data',
        },
      })
    );
    assert.throws(() =>
      loadConfig({
        skipDotenv: true,
        env: {
          BOT_DIR: 'E:\\fake\\DonixBot-MD-deploy',
          LOG_DIR: 'E:\\fake\\DonixBot-MD-deploy\\logs',
        },
      })
    );
  });

  test('SQLite data persists across close/reopen and redacts sensitive audit details', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-sqlite-persist-'));
    const dbPath = path.join(dir, 'manager.sqlite');
    try {
      const db1 = openDatabase(dbPath);
      const repos1 = new ManagerRepositories(db1);
      repos1.updateSettings({ botLabel: 'Persisted Bot', logRetentionLines: 250 });
      repos1.recordAudit('test.secret_check', 'admin', {
        password: 'super-secret-value',
        jwtToken: 'abc.def.ghi',
        pairingCode: '1234-5678',
        safeField: 'visible',
      });
      db1.close();

      const db2 = openDatabase(dbPath);
      const repos2 = new ManagerRepositories(db2);
      assert.equal(repos2.getSchemaVersion(), 3);
      assert.equal(repos2.getSettings().botLabel, 'Persisted Bot');
      assert.equal(repos2.getSettings().logRetentionLines, 250);
      const [event] = repos2.getAuditEvents(1);
      assert.equal(event.details.password, '[REDACTED]');
      assert.equal(event.details.jwtToken, '[REDACTED]');
      assert.equal(event.details.pairingCode, '[REDACTED]');
      assert.equal(event.details.safeField, 'visible');
      db2.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('redact helper recursively scrubs nested sensitive keys', () => {
    const cleaned = redact({
      user: 'admin',
      nested: {
        authorization: 'Bearer xyz',
        sessionData: { key: '123' },
        ok: true,
      },
    });
    assert.equal(cleaned.user, 'admin');
    assert.equal(cleaned.nested.authorization, '[REDACTED]');
    assert.equal(cleaned.nested.sessionData, '[REDACTED]');
    assert.equal(cleaned.nested.ok, true);
  });

  test('PM2 guard forbids resurrect, delete, kill, and unapproved process names', () => {
    for (const forbidden of ['resurrect', 'delete', 'kill', 'flush', 'reset', 'save']) {
      assert.throws(() => assertActionAllowed(forbidden), /forbidden/);
    }
    assert.throws(() => assertProcessAllowed('other-app', ['donixbot-md']), /not permitted by PM2 allowlist/);
    assert.doesNotThrow(() => assertProcessAllowed('donixbot-md', ['donixbot-md']));
  });

  test('Pm2CliAdapter uses mocked execFile with shell:false and respects enableLiveBotControl', async () => {
    const calls = [];
    const mockExecFile = (cmd, args, opts, cb) => {
      calls.push({ cmd, args, opts });
      if (args[0] === 'jlist') {
        return cb(
          null,
          JSON.stringify([
            { name: 'donixbot-md', pid: 4321, monit: { memory: 120 * 1024 * 1024, cpu: 2 }, pm2_env: { status: 'online', restart_time: 1, pm_uptime: Date.now() - 10000 } },
          ]),
          ''
        );
      }
      return cb(null, 'ok', '');
    };

    const disabledAdapter = new Pm2CliAdapter({
      config: {
        enableLiveBotControl: false,
        allowedPm2Processes: ['donixbot-md'],
        pm2ProcessName: 'donixbot-md',
      },
      execFileImpl: mockExecFile,
    });
    await assert.rejects(() => disabledAdapter.deploy('donixbot-md'), /disabled/);
    assert.equal(calls.length, 0);

    const enabledAdapter = new Pm2CliAdapter({
      config: {
        enableLiveBotControl: true,
        allowedPm2Processes: ['donixbot-md'],
        pm2ProcessName: 'donixbot-md',
      },
      execFileImpl: mockExecFile,
    });
    const status = await enabledAdapter.deploy('donixbot-md');
    assert.equal(status.status, 'online');
    assert.equal(status.pid, 4321);
    assert.equal(calls[0].cmd, 'pm2');
    assert.deepEqual(calls[0].args, ['start', 'donixbot-md']);
    assert.equal(calls[0].opts.shell, false);
  });

  test('MockBotAdapter refuses live pairing when integration mode is not mock', () => {
    const adapter = new MockBotAdapter({
      config: { botIntegrationMode: 'pm2', enableLiveBotControl: false },
      pm2Adapter: {},
      repos: { recordAudit() {} },
      logger: { info() {} },
      eventBus: { emit() {} },
    });
    assert.throws(() => adapter.requestPairing('919876543210', 'admin'), /IPC integration/);
  });

  test('Manager IPC client uses loopback, instance ownership headers and request timeouts', async () => {
    const secretA2 = deriveBotIpcSecret('j'.repeat(32), 'inst_a', 'owner_a');
    assert.equal(secretA2.length, 64);
    assert.notEqual(secretA2, deriveBotIpcSecret('j'.repeat(32), 'inst_b', 'owner_b'));
    const secretA = 'a'.repeat(32);
    let statusCalls = 0;
    let pairingCalls = 0;
    const server = http.createServer((req, res) => {
      const auth = req.headers.authorization;
      if (auth !== `Bearer ${secretA}` ||
          req.headers['x-instance-id'] !== 'inst_a' ||
          req.headers['x-owner-id'] !== 'owner_a') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
        return;
      }
      if (req.url === '/status') {
        statusCalls += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, data: { instanceId: 'inst_a', connected: false } }));
        return;
      }
      if (req.url === '/pair' && req.method === 'POST') {
        pairingCalls += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, data: { code: 'TEST-CODE' } }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Not found' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const clientA = new BotIpcClient({
        secret: secretA,
        instanceId: 'inst_a',
        ownerId: 'owner_a',
        port: server.address().port,
        timeoutMs: 1000,
      });
      assert.deepEqual((await clientA.getStatus()).data, { instanceId: 'inst_a', connected: false });
      assert.equal((await clientA.requestPairing('919876543210')).data.code, 'TEST-CODE');
      assert.equal(statusCalls, 1);
      assert.equal(pairingCalls, 1);

      const wrongOwner = new BotIpcClient({
        secret: secretA,
        instanceId: 'inst_a',
        ownerId: 'owner_b',
        port: server.address().port,
      });
      await assert.rejects(() => wrongOwner.getStatus(), (error) => error.code === 'IPC_AUTH_FAILED');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
