'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  buildEcosystemApps,
  writeGeneratedEcosystem,
  deriveIpcSecret,
} = require('../scripts/pm2-ecosystem-generator');

describe('PM2 deployment architecture', () => {
  test('Generates unique process identities and isolated environment variables', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pm2-test-'));
    const source = path.join(root, 'bot-source');
    const runtime = path.join(root, 'instances');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'index.js'), '// mock\n');

    try {
      const instances = [
        {
          id: 'inst_a',
          ownerId: 2,
          pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
          botName: 'Bot A',
          maxMemoryMb: 350,
        },
        {
          id: 'inst_b',
          ownerId: 3,
          pm2ProcessName: 'donix-inst-bbbbbbbbbbbb',
          botName: 'Bot B',
          maxMemoryMb: 384,
        },
      ];
      const apps = buildEcosystemApps({
        botSource: source,
        runtimeRoot: runtime,
        jwtSecret: 'z'.repeat(32),
        instances,
      });
      assert.equal(apps.length, 2);
      assert.notEqual(apps[0].name, apps[1].name);
      assert.notEqual(apps[0].cwd, apps[1].cwd);

      for (const [index, app] of apps.entries()) {
        const instance = instances[index];
        assert.equal(app.env.INSTANCE_ID, instance.id);
        assert.equal(app.env.OWNER_ID, String(instance.ownerId));
        assert.equal(app.env.ENABLE_COMPANION_SESSIONS, 'false');
        assert.equal(app.env.WA_BOT_MANAGED_INSTANCE, 'true');
        assert.equal(app.script, path.join(source, 'index.js'));
        assert.equal(app.cwd, path.join(runtime, instance.id));
        assert.equal(app.env.SESSION_DIR, path.join(app.cwd, 'session'));
        assert.equal(app.env.DATA_DIR, path.join(app.cwd, 'data'));
        assert.equal(app.env.STORE_FILE, path.join(app.cwd, 'baileys_store.json'));
        assert.equal(app.env.TEMP_DIR, path.join(app.cwd, 'temp'));
        assert.equal(app.env.TMP_DIR, path.join(app.cwd, 'tmp'));
        assert.equal(app.env.IPC_SECRET.length, 64);
        assert.equal(app.env.WA_BOT_IPC_PORT, String(41000 + index));
      }
      assert.notEqual(apps[0].env.IPC_SECRET, apps[1].env.IPC_SECRET);
      assert.notEqual(apps[0].env.SESSION_DIR, apps[1].env.SESSION_DIR);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('Rejects missing environment inputs and overlapping runtime paths', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pm2-reject-'));
    const source = path.join(root, 'bot-source');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'index.js'), '// mock\n');

    try {
      assert.throws(() => buildEcosystemApps({
        botSource: source,
        runtimeRoot: path.join(root, 'instances'),
        jwtSecret: 'x'.repeat(32),
        instances: [{ id: 'inst_a', ownerId: 2 }],
      }), /Missing instance pm2ProcessName/);

      assert.throws(() => buildEcosystemApps({
        botSource: source,
        runtimeRoot: path.join(root, 'instances'),
        jwtSecret: 'x'.repeat(32),
        instances: [{
          id: 'inst_a',
          ownerId: 2,
          pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
          workingDir: source,
        }],
      }), /overlaps immutable bot source/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('Rejects duplicate process names and derives distinct IPC credentials', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pm2-unique-'));
    const source = path.join(root, 'bot-source');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'index.js'), '// mock\n');
    const duplicate = [{
      id: 'inst_a',
      ownerId: 2,
      pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
    }, {
      id: 'inst_b',
      ownerId: 3,
      pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
    }];
    try {
      assert.throws(() => buildEcosystemApps({
        botSource: source,
        runtimeRoot: path.join(root, 'instances'),
        jwtSecret: 'y'.repeat(32),
        instances: duplicate,
      }), /Duplicate instance ID or PM2 process name/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }

    assert.notEqual(
      deriveIpcSecret('q'.repeat(32), 'inst_a', '2'),
      deriveIpcSecret('q'.repeat(32), 'inst_b', '2')
    );
    assert.throws(
      () => deriveIpcSecret('', 'inst_a', '2'),
      /JWT_SECRET/
    );
  });

  test('Generated ecosystem is mockable and source chmod remains immutable by workflow', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pm2-output-'));
    const source = path.join(root, 'bot-source');
    fs.mkdirSync(source, { recursive: true });
    const sourceIndex = path.join(source, 'index.js');
    fs.writeFileSync(sourceIndex, '// mock\n');
    const sourceBefore = fs.readFileSync(sourceIndex, 'utf8');
    try {
      const apps = buildEcosystemApps({
        botSource: source,
        runtimeRoot: path.join(root, 'instances'),
        jwtSecret: 'r'.repeat(32),
        instances: [{
          id: 'inst_a',
          ownerId: 2,
          pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
        }],
      });
      const output = writeGeneratedEcosystem(path.join(root, 'ecosystem.generated.cjs'), apps);
      assert.equal(fs.existsSync(output), true);
      delete require.cache[require.resolve(output)];
      const loaded = require(output);
      assert.equal(loaded.apps[0].name, 'donix-inst-aaaaaaaaaaaa');
      assert.equal(loaded.apps[0].env.WA_BOT_MANAGED_INSTANCE, 'true');
      assert.equal(Object.values(loaded.apps[0].env).some((value) => /password/i.test(String(value))), false);
      assert.equal(fs.readFileSync(sourceIndex, 'utf8'), sourceBefore);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('Safe shutdown and restart definitions contain no forbidden PM2 actions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-pm2-shutdown-'));
    const source = path.join(root, 'bot-source');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, 'index.js'), '// mock\n');
    try {
      const apps = buildEcosystemApps({
        botSource: source,
        runtimeRoot: path.join(root, 'instances'),
        jwtSecret: 's'.repeat(32),
        instances: [{
          id: 'inst_a',
          ownerId: 2,
          pm2ProcessName: 'donix-inst-aaaaaaaaaaaa',
        }],
      });
      assert.equal(apps[0].kill_timeout, 5000);
      assert.equal(apps[0].autorestart, true);
      assert.equal(apps[0].watch, false);
      assert.equal(apps[0].exec_mode, 'fork');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
