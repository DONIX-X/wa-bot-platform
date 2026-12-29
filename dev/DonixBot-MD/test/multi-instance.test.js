'use strict';

const { test, describe, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const {
    getInstancePaths,
    assertSafeInstancePaths,
    resolveDataPath,
    companionSessionsEnabled
} = require('../lib/instancePaths');
const { GracefulLifecycle } = require('../lib/gracefulLifecycle');
const { createLocalIpcServer, timingSafeEqualText } = require('../lib/localIpc');

const envKeys = [
    'WA_BOT_MANAGED_INSTANCE',
    'INSTANCE_ID',
    'SESSION_DIR',
    'DATA_DIR',
    'STORE_FILE',
    'TEMP_DIR',
    'TMP_DIR',
    'ENABLE_COMPANION_SESSIONS',
    'OWNER_ID'
];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const originalCwd = process.cwd();

afterEach(() => {
    process.chdir(originalCwd);
    for (const key of envKeys) {
        if (originalEnv[key] === undefined) delete process.env[key];
        else process.env[key] = originalEnv[key];
    }
});

function tempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'donix-multi-instance-'));
}

describe('DONIX multi-instance compatibility', () => {
    test('standalone defaults preserve process.cwd paths', () => {
        const dir = tempDir();
        process.chdir(dir);
        delete process.env.WA_BOT_MANAGED_INSTANCE;
        delete process.env.INSTANCE_ID;
        delete process.env.SESSION_DIR;
        delete process.env.DATA_DIR;
        delete process.env.STORE_FILE;
        delete process.env.TEMP_DIR;
        delete process.env.TMP_DIR;

        const paths = getInstancePaths();
        assert.equal(paths.managed, false);
        assert.equal(paths.sessionDir, path.join(dir, 'session'));
        assert.equal(paths.dataDir, path.join(dir, 'data'));
        assert.equal(paths.storeFile, path.join(dir, 'baileys_store.json'));
        assert.equal(companionSessionsEnabled(paths), true);
        process.chdir(originalCwd);
        fs.rmSync(dir, { recursive: true, force: true });
    });

    test('managed instances receive independent session, data, store and temp paths', () => {
        const root = tempDir();
        const instanceDirs = [];
        for (const id of ['inst_a', 'inst_b']) {
            for (const key of ['SESSION_DIR', 'DATA_DIR', 'STORE_FILE', 'TEMP_DIR', 'TMP_DIR']) {
                delete process.env[key];
            }
            process.env.WA_BOT_MANAGED_INSTANCE = 'true';
            process.env.INSTANCE_ID = id;
            process.env.SESSION_DIR = path.join(root, id, 'session');
            process.env.DATA_DIR = path.join(root, id, 'data');
            process.env.STORE_FILE = path.join(root, id, 'baileys_store.json');
            process.env.TEMP_DIR = path.join(root, id, 'temp');
            process.env.TMP_DIR = path.join(root, id, 'tmp');
            const paths = getInstancePaths();
            assertSafeInstancePaths(paths);
            instanceDirs.push(paths);
            assert.equal(resolveDataPath('warnings.json').startsWith(paths.dataDir), true);
        }
        assert.notEqual(instanceDirs[0].sessionDir, instanceDirs[1].sessionDir);
        assert.notEqual(instanceDirs[0].dataDir, instanceDirs[1].dataDir);
        assert.notEqual(instanceDirs[0].storeFile, instanceDirs[1].storeFile);
        assert.notEqual(instanceDirs[0].tempDir, instanceDirs[1].tempDir);
        fs.rmSync(root, { recursive: true, force: true });
    });

    test('managed companion sessions are disabled by default but standalone remains enabled', () => {
        delete process.env.ENABLE_COMPANION_SESSIONS;
        process.env.WA_BOT_MANAGED_INSTANCE = 'true';
        process.env.INSTANCE_ID = 'inst_test';
        assert.equal(companionSessionsEnabled(getInstancePaths()), false);

        delete process.env.WA_BOT_MANAGED_INSTANCE;
        delete process.env.INSTANCE_ID;
        assert.equal(companionSessionsEnabled(getInstancePaths()), true);
    });

    test('protected and shared session paths are rejected', () => {
        assert.throws(() => assertSafeInstancePaths({
            managed: true,
            instanceId: 'inst_bad',
            sessionDir: 'E:\\fake\\DonixBot-MD-deploy\\session',
            dataDir: 'C:\\temp\\inst\\data',
            storeFile: 'C:\\temp\\inst\\baileys_store.json',
            tempDir: 'C:\\temp\\inst\\temp',
            tmpDir: 'C:\\temp\\inst\\tmp'
        }), /Unsafe sessionDir|protected production/);
    });

    test('graceful lifecycle is idempotent and flushes stores', async () => {
        const lifecycle = new GracefulLifecycle();
        let flushes = 0;
        let closes = 0;
        lifecycle.trackTimer(setTimeout(() => {}, 10000));
        lifecycle.trackFlusher(async () => { flushes += 1; });
        lifecycle.trackSocket({ ws: { close: async () => { closes += 1; } } });
        await lifecycle.shutdown('SIGTERM');
        await lifecycle.shutdown('SIGTERM');
        assert.equal(flushes, 1);
        assert.equal(closes, 1);
    });

    test('managed update command is blocked without invoking shell or source updates', async () => {
        process.env.WA_BOT_MANAGED_INSTANCE = 'true';
        process.env.INSTANCE_ID = 'inst_update';
        process.env.SESSION_DIR = path.join(tempDir(), 'session');
        process.env.DATA_DIR = path.join(tempDir(), 'data');
        process.env.STORE_FILE = path.join(tempDir(), 'store.json');
        process.env.ENABLE_COMPANION_SESSIONS = 'false';

        const updateCommand = require('../commands/update');
        let sent = '';
        await updateCommand(
            { sendMessage: async (_chatId, payload) => { sent = payload.text; } },
            'chat',
            { key: { fromMe: true, remoteJid: 'owner@s.whatsapp.net' } }
        );
        assert.match(sent, /Updates are disabled for managed instances/);
    });

    test('IPC rejects missing, wrong-secret and wrong-instance requests', async () => {
        const root = tempDir();
        process.env.WA_BOT_MANAGED_INSTANCE = 'true';
        process.env.INSTANCE_ID = 'inst_ipc';
        process.env.SESSION_DIR = path.join(root, 'session');
        process.env.DATA_DIR = path.join(root, 'data');
        process.env.STORE_FILE = path.join(root, 'store.json');
        process.env.OWNER_ID = 'owner_42';
        const secret = '0123456789abcdef0123456789abcdef';
        let pairCalls = 0;
        const server = createLocalIpcServer({
            secret,
            port: 0,
            statusProvider: async () => ({ instanceId: 'inst_ipc', connected: false }),
            pairRequester: async phoneNumber => {
                pairCalls += 1;
                return { phoneNumber, code: 'TEST-CODE' };
            },
            pairStatusProvider: async () => ({ active: false })
        });
        await new Promise(resolve => server.once('listening', resolve));
        const port = server.address().port;

        async function request(headers = {}, method = 'GET', url = '/status', body) {
            const secureHeaders = { ...headers };
            if (secureHeaders.Authorization) {
                secureHeaders['x-request-timestamp'] =
                    secureHeaders['x-request-timestamp'] || String(Date.now());
                secureHeaders['x-request-nonce'] =
                    secureHeaders['x-request-nonce'] || crypto.randomBytes(16).toString('hex');
            }
            return await new Promise((resolve, reject) => {
                const req = http.request({
                    host: '127.0.0.1',
                    port,
                    method,
                    path: url,
                    headers: secureHeaders
                }, res => {
                    let raw = '';
                    res.on('data', chunk => { raw += chunk; });
                    res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
                });
                req.on('error', reject);
                if (body) req.write(JSON.stringify(body));
                req.end();
            });
        }

        assert.equal((await request()).status, 401);
        assert.equal((await request({ Authorization: `Bearer ${secret}` })).status, 403);
        assert.equal((await request({
            Authorization: `Bearer ${secret}`,
            'x-instance-id': 'other_instance'
        })).status, 403);
        assert.equal((await request({
            Authorization: `Bearer ${secret}`,
            'x-instance-id': 'inst_ipc',
            'x-owner-id': 'other_owner'
        })).status, 403);
        const authorized = await request({
            Authorization: `Bearer ${secret}`,
            'x-instance-id': 'inst_ipc',
            'x-owner-id': 'owner_42'
        });
        assert.equal(authorized.status, 200);

        const paired = await request({
            Authorization: `Bearer ${secret}`,
            'x-instance-id': 'inst_ipc',
            'x-owner-id': 'owner_42',
            'content-type': 'application/json'
        }, 'POST', '/pair', { phoneNumber: '919876543210' });
        assert.equal(paired.status, 200);
        assert.equal(pairCalls, 1);
        assert.equal(timingSafeEqualText('inst_ipc', 'inst_ipc'), true);

        const replayNonce = crypto.randomBytes(16).toString('hex');
        const replayHeaders = {
            Authorization: `Bearer ${secret}`,
            'x-instance-id': 'inst_ipc',
            'x-owner-id': 'owner_42',
            'x-request-timestamp': String(Date.now()),
            'x-request-nonce': replayNonce
        };
        assert.equal((await request(replayHeaders)).status, 200);
        assert.equal((await request(replayHeaders)).status, 409);

        await new Promise(resolve => server.close(resolve));
        fs.rmSync(root, { recursive: true, force: true });
    });
});
