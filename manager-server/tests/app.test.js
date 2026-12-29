'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createApp } = require('../src/app');

function makePasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

async function startTempApp(envOverrides = {}, extraOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-phase2-test-'));
  const instance = createApp({
    skipDotenv: true,
    silent: true,
    disableFileLogs: true,
    ...extraOverrides,
    env: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '0',
      DATA_DIR: path.join(dir, 'data'),
      DB_PATH: path.join(dir, 'data', 'manager.sqlite'),
      LOG_DIR: path.join(dir, 'logs'),
      BOT_INTEGRATION_MODE: 'mock',
      ENABLE_LIVE_BOT_CONTROL: 'false',
      RATE_LIMIT_MAX: '200',
      AUTH_RATE_LIMIT_MAX: '100',
      MAX_SSE_CLIENTS: '2',
      ...envOverrides,
    },
  });
  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    dir,
    baseUrl,
    instance,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

describe('WA BOT Phase 2 Manager Backend API', () => {
  let ctx;
  let token;
  const testPassword = 'test-only-password-' + crypto.randomBytes(8).toString('hex');
  const testSecret = crypto.randomBytes(32).toString('hex');

  before(async () => {
    ctx = await startTempApp({
      JWT_SECRET: testSecret,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: makePasswordHash(testPassword),
    });
  });

  after(async () => {
    if (ctx) await ctx.close();
  });

  test('GET /api/server/health and /health return SQLite status and security headers', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/server/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, 'healthy');
    assert.equal(body.database, 'sqlite');
    assert.equal(body.schemaVersion, 3);
    assert.equal(body.integrationMode, 'mock');
    assert.equal(body.authConfigured, true);

    const aliasRes = await fetch(`${ctx.baseUrl}/health`);
    assert.equal(aliasRes.status, 200);
  });

  test('Protected endpoints reject missing and malformed tokens', async () => {
    for (const endpoint of [
      '/api/auth/status',
      '/api/server/status',
      '/api/bot/status',
      '/api/bot/pair/status',
      '/api/deployment/logs',
      '/api/monitor/resources',
      '/api/connection/status',
      '/api/settings',
    ]) {
      const res = await fetch(`${ctx.baseUrl}${endpoint}`);
      assert.equal(res.status, 401, `Expected 401 for ${endpoint}`);
    }

    const tampered = await fetch(`${ctx.baseUrl}/api/server/status`, {
      headers: { Authorization: 'Bearer fake.token.value' },
    });
    assert.equal(tampered.status, 401);
    assert.equal((await tampered.json()).error.code, 'INVALID_TOKEN');
  });

  test('Malformed JSON returns 400 INVALID_JSON', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'INVALID_JSON');
  });

  test('Auth login, status, refresh, and SQLite-backed logout revocation', async () => {
    const badRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
    });
    assert.equal(badRes.status, 401);

    const loginRes = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: testPassword, clientLabel: 'flutter-test' }),
    });
    assert.equal(loginRes.status, 200);
    const firstToken = (await loginRes.json()).data.token;

    const statusRes = await fetch(`${ctx.baseUrl}/api/auth/status`, {
      headers: { Authorization: `Bearer ${firstToken}` },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.data.authenticated, true);
    assert.equal(statusBody.data.user.username, 'admin');

    const refreshRes = await fetch(`${ctx.baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${firstToken}` },
    });
    assert.equal(refreshRes.status, 200);
    const secondToken = (await refreshRes.json()).data.token;
    assert.notEqual(secondToken, firstToken);

    const revokedOld = await fetch(`${ctx.baseUrl}/api/auth/status`, {
      headers: { Authorization: `Bearer ${firstToken}` },
    });
    assert.equal(revokedOld.status, 401);
    assert.equal((await revokedOld.json()).error.code, 'TOKEN_REVOKED');

    const logoutRes = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secondToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${ctx.baseUrl}/api/auth/status`, {
      headers: { Authorization: `Bearer ${secondToken}` },
    });
    assert.equal(afterLogout.status, 401);
    assert.equal((await afterLogout.json()).error.code, 'TOKEN_REVOKED');

    // Acquire active token for remaining tests
    const nextLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: testPassword }),
    });
    token = (await nextLogin.json()).data.token;
  });

  test('Account locks temporarily after repeated failed logins', async () => {
    const lockCtx = await startTempApp({
      JWT_SECRET: testSecret,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: makePasswordHash(testPassword),
      MAX_FAILED_LOGINS: '2',
      LOCKOUT_SECONDS: '120',
    });
    try {
      assert.equal(
        (
          await fetch(`${lockCtx.baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'admin', password: 'bad-1' }),
          })
        ).status,
        401
      );
      assert.equal(
        (
          await fetch(`${lockCtx.baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'admin', password: 'bad-2' }),
          })
        ).status,
        401
      );
      const lockedRes = await fetch(`${lockCtx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: testPassword }),
      });
      assert.equal(lockedRes.status, 429);
      assert.equal((await lockedRes.json()).error.code, 'ACCOUNT_LOCKED');
    } finally {
      await lockCtx.close();
    }
  });

  test('Bot status and mock pairing remain separate from deployment and mask phone numbers', async () => {
    const statusRes = await fetch(`${ctx.baseUrl}/api/bot/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = await statusRes.json();
    assert.equal(statusBody.data.adapter, 'mock');
    assert.equal(statusBody.data.sessionAccessPolicy, 'READ_ONLY_UNTOUCHED');
    assert.equal(statusBody.data.socketOwner, 'external_donixbot_process');

    const badPhone = await fetch(`${ctx.baseUrl}/api/bot/pair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: 'abc' }),
    });
    assert.equal(badPhone.status, 400);

    const pairRes = await fetch(`${ctx.baseUrl}/api/bot/pair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: '+91 98765 43210' }),
    });
    assert.equal(pairRes.status, 201);
    const pairBody = await pairRes.json();
    assert.equal(pairBody.data.simulated, true);
    assert.match(pairBody.data.code, /^[A-F0-9]{4}-[A-F0-9]{4}$/);
    assert.ok(pairBody.data.maskedPhone.endsWith('3210'));
    assert.ok(!pairBody.data.maskedPhone.includes('98765'));

    const pairStatus = await fetch(`${ctx.baseUrl}/api/bot/pair/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(pairStatus.status, 200);
    assert.equal((await pairStatus.json()).data.active, true);
  });

  test('Deployment endpoints enforce explicit confirmation, PM2 allowlist, and record SQLite history', async () => {
    const noConfirm = await fetch(`${ctx.baseUrl}/api/deployment/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(noConfirm.status, 400);
    assert.equal((await noConfirm.json()).error.code, 'CONFIRMATION_REQUIRED');

    const unauthorizedProc = await fetch(`${ctx.baseUrl}/api/deployment/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true, processName: 'arbitrary-process' }),
    });
    assert.equal(unauthorizedProc.status, 403);
    assert.equal((await unauthorizedProc.json()).error.code, 'PROCESS_NOT_ALLOWED');

    const deployRes = await fetch(`${ctx.baseUrl}/api/deployment/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(deployRes.status, 200);
    assert.equal((await deployRes.json()).data.process.status, 'online');

    const restartRes = await fetch(`${ctx.baseUrl}/api/deployment/restart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(restartRes.status, 200);
    assert.equal((await restartRes.json()).data.process.restarts, 1);

    const stopRes = await fetch(`${ctx.baseUrl}/api/deployment/stop`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(stopRes.status, 200);
    assert.equal((await stopRes.json()).data.process.status, 'stopped');

    const logsRes = await fetch(`${ctx.baseUrl}/api/deployment/logs?source=pm2&limit=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logsRes.status, 200);
    assert.ok((await logsRes.json()).data.count >= 3);

    const historyRes = await fetch(`${ctx.baseUrl}/api/deployment/history?limit=10`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(historyRes.status, 200);
    const historyBody = await historyRes.json();
    assert.equal(historyBody.data.count, 3);
  });

  test('Monitor resources, connection status, server status, and settings persist in SQLite', async () => {
    const serverRes = await fetch(`${ctx.baseUrl}/api/server/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(serverRes.status, 200);
    assert.equal((await serverRes.json()).data.database.engine, 'node:sqlite');

    const monRes = await fetch(`${ctx.baseUrl}/api/monitor/resources`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(monRes.status, 200);
    const monBody = await monRes.json();
    assert.ok(monBody.data.memory.totalMb > 0);
    assert.equal(monBody.data.process.budgetMb, 220);

    const connRes = await fetch(`${ctx.baseUrl}/api/connection/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(connRes.status, 200);
    const connBody = await connRes.json();
    assert.equal(connBody.data.remoteAccess.provider, 'tailscale');
    assert.equal(connBody.data.remoteAccess.remoteVerified, false);

    const badSetting = await fetch(`${ctx.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: 'id', dbPath: '/tmp/hack' }),
    });
    assert.equal(badSetting.status, 400);

    const okSetting = await fetch(`${ctx.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ botLabel: 'Honor 7X Bot', metricsPollIntervalSec: 15 }),
    });
    assert.equal(okSetting.status, 200);
    assert.equal((await okSetting.json()).data.botLabel, 'Honor 7X Bot');

    const auditRes = await fetch(`${ctx.baseUrl}/api/server/audit?limit=20`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(auditRes.status, 200);
    assert.ok((await auditRes.json()).data.count >= 4);
  });

  test('SSE event stream delivers connected event cleanly', async () => {
    const controller = new AbortController();
    const res = await fetch(`${ctx.baseUrl}/api/monitor/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type').includes('text/event-stream'));
    const reader = res.body.getReader();
    const { value } = await reader.read();
    const chunk = new TextDecoder().decode(value);
    assert.ok(chunk.includes('event: connected'));
    controller.abort();
    await reader.cancel().catch(() => {});
  });

  test('Arbitrary shell routes return 404 and rate limiter returns 429', async () => {
    for (const p of ['/api/exec', '/api/shell', '/api/terminal', '/api/cmd']) {
      const res = await fetch(`${ctx.baseUrl}${p}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cmd: 'whoami' }),
      });
      assert.equal(res.status, 404);
    }

    const limitedCtx = await startTempApp({ RATE_LIMIT_MAX: '2' });
    try {
      assert.equal((await fetch(`${limitedCtx.baseUrl}/api/server/health`)).status, 200);
      assert.equal((await fetch(`${limitedCtx.baseUrl}/api/server/health`)).status, 200);
      const third = await fetch(`${limitedCtx.baseUrl}/api/server/health`);
      assert.equal(third.status, 429);
      assert.equal((await third.json()).error.code, 'RATE_LIMITED');
    } finally {
      await limitedCtx.close();
    }
  });

  test('Unconfigured auth fails closed with 503', async () => {
    const unconfCtx = await startTempApp({
      JWT_SECRET: 'change-me-to-a-long-random-secret',
      ADMIN_PASSWORD_HASH: '',
    });
    try {
      const res = await fetch(`${unconfCtx.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'any' }),
      });
      assert.equal(res.status, 503);
      assert.equal((await res.json()).error.code, 'AUTH_NOT_CONFIGURED');
    } finally {
      await unconfCtx.close();
    }
  });
});
