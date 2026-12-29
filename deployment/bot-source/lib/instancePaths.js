'use strict';

const path = require('node:path');

function absoluteFromEnv(name, fallback) {
    const configured = process.env[name];
    if (!configured || !String(configured).trim()) return fallback;
    return path.resolve(process.cwd(), String(configured).trim());
}

function getInstancePaths() {
    const workingDir = process.cwd();
    const managed = process.env.WA_BOT_MANAGED_INSTANCE === 'true' ||
        Boolean(process.env.INSTANCE_ID);

    const sessionDir = absoluteFromEnv('SESSION_DIR', path.join(workingDir, 'session'));
    const dataDir = absoluteFromEnv('DATA_DIR', path.join(workingDir, 'data'));
    const storeFile = absoluteFromEnv(
        'STORE_FILE',
        path.join(workingDir, 'baileys_store.json')
    );
    const tempDir = absoluteFromEnv('TEMP_DIR', path.join(workingDir, 'temp'));
    const tmpDir = absoluteFromEnv('TMP_DIR', path.join(workingDir, 'tmp'));

    return {
        workingDir,
        managed,
        instanceId: process.env.INSTANCE_ID || null,
        sessionDir,
        dataDir,
        storeFile,
        tempDir,
        tmpDir
    };
}

function ensureInstanceDirectories(paths = getInstancePaths()) {
    const fs = require('node:fs');
    for (const directory of [paths.dataDir, paths.tempDir, paths.tmpDir]) {
        fs.mkdirSync(directory, { recursive: true });
    }
    return paths;
}

function resolveDataPath(fileName) {
    const paths = getInstancePaths();
    const target = path.resolve(paths.dataDir, fileName);
    const normalizedDataDir = path.resolve(paths.dataDir).toLowerCase();
    const normalizedTarget = target.toLowerCase();
    if (normalizedTarget !== normalizedDataDir &&
        !normalizedTarget.startsWith(`${normalizedDataDir.replace(/[\\/]+$/, '')}${path.sep === '\\' ? '\\' : '/'}`)) {
        throw new Error('Data path escapes the isolated instance data directory.');
    }
    return target;
}

function companionSessionsEnabled(paths = getInstancePaths()) {
    if (process.env.ENABLE_COMPANION_SESSIONS === 'true') return true;
    if (process.env.ENABLE_COMPANION_SESSIONS === 'false') return false;
    return !paths.managed;
}

function assertSafeInstancePaths(paths = getInstancePaths()) {
    const normalized = Object.fromEntries(
        Object.entries(paths)
            .filter(([, value]) => typeof value === 'string')
            .map(([key, value]) => [key, path.resolve(value).replace(/\\/g, '/').toLowerCase()])
    );

    for (const key of ['sessionDir', 'dataDir', 'storeFile', 'tempDir', 'tmpDir']) {
        const value = normalized[key];
        if (
            value.includes('/donixbot-md-deploy/') ||
            value.endsWith('/donixbot-md-deploy') ||
            value.endsWith('/pairing_sessions') ||
            value.includes('/session/')
        ) {
            throw new Error(`Unsafe ${key}: protected production or shared session path.`);
        }
    }

    if (paths.managed && !paths.instanceId) {
        throw new Error('INSTANCE_ID is required for a managed bot instance.');
    }
    return paths;
}

module.exports = {
    getInstancePaths,
    ensureInstanceDirectories,
    resolveDataPath,
    companionSessionsEnabled,
    assertSafeInstancePaths
};
