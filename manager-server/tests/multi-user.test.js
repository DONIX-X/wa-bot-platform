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

async function startMultiUserApp(envOverrides = {}, extraOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-multiuser-test-'));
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
      INSTANCES_ROOT: path.join(dir, 'instances'),
      BOT_INTEGRATION_MODE: 'mock',
      ENABLE_LIVE_BOT_CONTROL: 'false',
      MAX_USERS: '5',
      MAX_INSTANCES: '5',
      MAX_CONCURRENT_INSTANCES: '2',
      MIN_AVAILABLE_RAM_MB: '256',
      MIN_STORAGE_FREE_MB: '64',
      RATE_LIMIT_MAX: '500',
      AUTH_RATE_LIMIT_MAX: '100',
      ...envOverrides,
    },
  });
  const server = await new Promise((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    instance,
    async login(username, password) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const body = await res.json();
      assert.equal(res.status, 200, `Login failed for ${username}: ${JSON.stringify(body)}`);
      return body.data.token;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      instance.close();
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

describe('Multi-User (Max 5) & Multi-Instance Isolation', () => {
  let ctx;
  const adminPassword = 'AdminPass!-' + crypto.randomBytes(6).toString('hex');
  const userPassword = 'UserPass!-' + crypto.randomBytes(6).toString('hex');
  const testSecret = crypto.randomBytes(32).toString('hex');
  let adminToken;
  let user1;
  let user2;
  let user1Token;
  let user2Token;
  let inst1;
  let inst2;

  before(async () => {
    ctx = await startMultiUserApp({
      JWT_SECRET: testSecret,
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: makePasswordHash(adminPassword),
    });
    adminToken = await ctx.login('admin', adminPassword);
  });

  after(async () => {
    if (ctx) await ctx.close();
  });

  test('Enforces single administrator account (cannot create a second admin)', async () => {
    const secondAdmin = await fetch(`${ctx.baseUrl}/api/users`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin2', password: userPassword, role: 'admin' }),
    });
    assert.equal(secondAdmin.status, 409);
    assert.equal((await secondAdmin.json()).error.code, 'ADMIN_LIMIT_REACHED');
  });

  test('Enforces hard 5-user limit (1 admin + 4 users) and rejects 6th user', async () => {
    const created = [];
    for (let i = 1; i <= 4; i++) {
      const res = await fetch(`${ctx.baseUrl}/api/users`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `member${i}`, password: userPassword, role: 'user' }),
      });
      assert.equal(res.status, 201);
      const body = await res.json();
      created.push(body.data.user);
      assert.equal(body.data.user.role, 'user');
      assert.equal(body.data.user.password_hash, undefined);
    }
    user1 = created[0];
    user2 = created[1];

    const listRes = await fetch(`${ctx.baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.data.totalUsers, 5);
    assert.equal(listBody.data.maxUsers, 5);
    assert.equal(listBody.data.availableSlots, 0);

    // 6th user must be rejected with 409 USER_LIMIT_REACHED
    const sixthRes = await fetch(`${ctx.baseUrl}/api/users`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'member5', password: userPassword, role: 'user' }),
    });
    assert.equal(sixthRes.status, 409);
    assert.equal((await sixthRes.json()).error.code, 'USER_LIMIT_REACHED');

    user1Token = await ctx.login('member1', userPassword);
    user2Token = await ctx.login('member2', userPassword);
  });

  test('Normal users cannot access admin-only endpoints', async () => {
    for (const [method, endpoint] of [
      ['GET', '/api/users'],
      ['POST', '/api/users'],
      ['DELETE', `/api/users/${user2.id}`],
      ['GET', '/api/server/audit'],
      ['GET', '/api/bot/status'],
      ['POST', '/api/deployment/deploy'],
    ]) {
      const res = await fetch(`${ctx.baseUrl}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
        body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 403, `Expected 403 for ${method} ${endpoint}`);
    }

    const patchSettings = await fetch(`${ctx.baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ botLabel: 'Hijacked' }),
    });
    assert.equal(patchSettings.status, 403);
  });

  test('Users get isolated instances with distinct PM2 names and session directories', async () => {
    const r1 = await fetch(`${ctx.baseUrl}/api/instances`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Member 1 Bot' }),
    });
    assert.equal(r1.status, 201);
    inst1 = (await r1.json()).data;

    const r2 = await fetch(`${ctx.baseUrl}/api/instances`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user2Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Member 2 Bot' }),
    });
    assert.equal(r2.status, 201);
    inst2 = (await r2.json()).data;

    assert.notEqual(inst1.id, inst2.id);
    assert.notEqual(inst1.pm2ProcessName, inst2.pm2ProcessName);
    // Raw filesystem sessionDir must not be leaked in API responses
    assert.equal(inst1.sessionDir, undefined);
    assert.equal(inst1.workingDir, undefined);
    assert.equal(inst1.launchSpec.sharedBotSource, true);
    assert.equal(inst1.launchSpec.duplicatesNodeModules, false);

    // Internal DB session directories must be strictly separate
    const dbInst1 = ctx.instance.repos.getInstanceById(inst1.id);
    const dbInst2 = ctx.instance.repos.getInstanceById(inst2.id);
    assert.notEqual(dbInst1.sessionDir, dbInst2.sessionDir);
    assert.notEqual(dbInst1.workingDir, dbInst2.workingDir);
    assert.equal(fs.existsSync(dbInst1.sessionDir), true);
    assert.equal(fs.existsSync(dbInst2.sessionDir), true);

    // Separate per-instance configuration is isolated and allowlisted
    const badCfg = await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionDir: '/tmp/shared', enableCompanionSessions: true }),
    });
    assert.equal(badCfg.status, 400);

    const cfg1 = await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ botName: 'Alpha Bot', commandMode: 'public', maxMemoryMb: 384 }),
    });
    assert.equal(cfg1.status, 200);
    assert.equal((await cfg1.json()).data.botName, 'Alpha Bot');

    const cfg2 = await (
      await fetch(`${ctx.baseUrl}/api/instances/${inst2.id}/config`, {
        headers: { Authorization: `Bearer ${user2Token}` },
      })
    ).json();
    assert.equal(cfg2.data.botName, 'Member 2 Bot');
    assert.equal(cfg2.data.commandMode, 'private');

    // Cross-user config access is forbidden
    const crossCfg = await fetch(`${ctx.baseUrl}/api/instances/${inst2.id}/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ botName: 'Hijack' }),
    });
    assert.equal(crossCfg.status, 403);

    // 2nd instance for same normal user is rejected
    const dupRes = await fetch(`${ctx.baseUrl}/api/instances`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Extra Bot' }),
    });
    assert.equal(dupRes.status, 409);

    // User 1 sees only inst1; Admin sees both
    const listU1 = await (
      await fetch(`${ctx.baseUrl}/api/instances`, {
        headers: { Authorization: `Bearer ${user1Token}` },
      })
    ).json();
    assert.equal(listU1.data.instances.length, 1);
    assert.equal(listU1.data.instances[0].id, inst1.id);

    const listAdmin = await (
      await fetch(`${ctx.baseUrl}/api/instances`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(listAdmin.data.instances.length, 2);
    assert.equal(listAdmin.data.summary.totalUsers, 5);
  });

  test('Strict per-instance ownership blocks cross-user read, pair, deploy, logs, delete', async () => {
    for (const [method, url, body] of [
      ['GET', `/api/instances/${inst2.id}`],
      ['DELETE', `/api/instances/${inst2.id}`],
      ['POST', `/api/instances/${inst2.id}/pair`, { phoneNumber: '919876543210' }],
      ['GET', `/api/instances/${inst2.id}/pair/status`],
      ['POST', `/api/instances/${inst2.id}/deploy`, { confirm: true }],
      ['POST', `/api/instances/${inst2.id}/stop`, { confirm: true }],
      ['POST', `/api/instances/${inst2.id}/restart`, { confirm: true }],
      ['GET', `/api/instances/${inst2.id}/logs`],
    ]) {
      const res = await fetch(`${ctx.baseUrl}${url}`, {
        method,
        headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(res.status, 403, `Expected 403 for cross-user ${method} ${url}`);
    }
  });

  test('Pairing is isolated per instance and never auto-deploys', async () => {
    const p1 = await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/pair`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: '919876500001' }),
    });
    assert.equal(p1.status, 201);
    const p1Body = await p1.json();
    assert.match(p1Body.data.code, /^[A-F0-9]{4}-[A-F0-9]{4}$/);
    assert.ok(p1Body.data.maskedPhone.endsWith('0001'));

    // Instance 1 must still be stopped after pairing
    const d1 = await (
      await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}`, {
        headers: { Authorization: `Bearer ${user1Token}` },
      })
    ).json();
    assert.equal(d1.data.status, 'stopped');
    assert.equal(d1.data.pairing.active, true);

    // Instance 2 pairing status must remain unaffected
    const ps2 = await (
      await fetch(`${ctx.baseUrl}/api/instances/${inst2.id}/pair/status`, {
        headers: { Authorization: `Bearer ${user2Token}` },
      })
    ).json();
    assert.equal(ps2.data.active, false);
    assert.equal(ps2.data.maskedPhone, null);
  });

  test('Deploy, restart, logs, stop work independently and enforce concurrent limit', async () => {
    const deploy1 = await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(deploy1.status, 200);
    assert.equal((await deploy1.json()).data.instance.status, 'running');

    const deploy2 = await fetch(`${ctx.baseUrl}/api/instances/${inst2.id}/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user2Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(deploy2.status, 200);
    assert.equal((await deploy2.json()).data.instance.status, 'running');

    // Create a 3rd instance owned by admin — deploy must fail with 507 (maxConcurrentInstances=2)
    const inst3Res = await fetch(`${ctx.baseUrl}/api/instances`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin Bot' }),
    });
    assert.equal(inst3Res.status, 201);
    const inst3 = (await inst3Res.json()).data;

    const blockedDeploy = await fetch(`${ctx.baseUrl}/api/instances/${inst3.id}/deploy`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(blockedDeploy.status, 507);
    assert.equal((await blockedDeploy.json()).error.code, 'INSUFFICIENT_RESOURCES');

    // Existing bots stay running after rejected deploy
    const s1 = await (
      await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}`, {
        headers: { Authorization: `Bearer ${user1Token}` },
      })
    ).json();
    assert.equal(s1.data.status, 'running');

    // Logs are isolated per instance
    const logs1 = await (
      await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/logs`, {
        headers: { Authorization: `Bearer ${user1Token}` },
      })
    ).json();
    assert.ok(logs1.data.entries.every((e) => e.processName === inst1.pm2ProcessName));

    // Restart increments restart count
    const restart1 = await fetch(`${ctx.baseUrl}/api/instances/${inst1.id}/restart`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(restart1.status, 200);
    assert.equal((await restart1.json()).data.instance.restartCount, 1);

    // Graceful shutdown stops all mock instances safely
    await ctx.instance.services.instanceService.shutdownAll();
    const afterShutdown = await (
      await fetch(`${ctx.baseUrl}/api/instances`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json();
    assert.equal(afterShutdown.data.summary.runningInstances, 0);
  });

  test('Low available RAM blocks deployment safely with 507', async () => {
    const lowMemCtx = await startMultiUserApp(
      {
        JWT_SECRET: testSecret,
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD_HASH: makePasswordHash(adminPassword),
        MIN_AVAILABLE_RAM_MB: '900',
      },
      {
        systemMetricsService: {
          getMetrics: () => ({
            platform: 'android',
            arch: 'arm64',
            nodeVersion: 'v24.0.0',
            uptimeSeconds: 100,
            hostUptimeSeconds: 500,
            cpuCount: 8,
            loadAverage: [1.5, 1.2, 1.0],
            memory: { totalMb: 4096, usedMb: 3500, freeMb: 596, usedPercent: 85.4 },
            process: { pid: 100, rssMb: 70, heapUsedMb: 30, heapTotalMb: 40, budgetMb: 220 },
            disk: { totalMb: 32000, freeMb: 8000, usedPercent: 75 },
          }),
        },
      }
    );
    try {
      const tok = await lowMemCtx.login('admin', adminPassword);
      const inst = (
        await (
          await fetch(`${lowMemCtx.baseUrl}/api/instances`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Low RAM Test' }),
          })
        ).json()
      ).data;

      const deployRes = await fetch(`${lowMemCtx.baseUrl}/api/instances/${inst.id}/deploy`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      assert.equal(deployRes.status, 507);
      const body = await deployRes.json();
      assert.equal(body.error.code, 'INSUFFICIENT_RESOURCES');
      assert.ok(body.error.message.includes('Available RAM'));
    } finally {
      await lowMemCtx.close();
    }
  });

  test('Revoking a user invalidates their active JWT immediately', async () => {
    const delRes = await fetch(`${ctx.baseUrl}/api/users/${user2.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);
    assert.equal((await delRes.json()).data.deleted, true);

    const afterRevoke = await fetch(`${ctx.baseUrl}/api/auth/status`, {
      headers: { Authorization: `Bearer ${user2Token}` },
    });
    assert.equal(afterRevoke.status, 401);
  });
});
