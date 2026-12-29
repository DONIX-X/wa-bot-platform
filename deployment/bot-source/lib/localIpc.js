'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { getInstancePaths } = require('./instancePaths');

function timingSafeEqualText(actual, expected) {
    const actualBuffer = Buffer.from(String(actual || ''));
    const expectedBuffer = Buffer.from(String(expected || ''));
    return actualBuffer.length === expectedBuffer.length &&
        crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

function readJson(req, limitBytes = 64 * 1024) {
    return new Promise((resolve, reject) => {
        let raw = '';
        let settled = false;
        req.setEncoding('utf8');
        req.on('data', chunk => {
            raw += chunk;
            if (raw.length > limitBytes) {
                settled = true;
                reject(new Error('Request body too large'));
                req.destroy();
            }
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            if (!raw) return resolve({});
            try {
                resolve(JSON.parse(raw));
            } catch {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

function sendJson(res, status, body) {
    res.writeHead(status, {
        'content-type': 'application/json',
        'cache-control': 'no-store'
    });
    res.end(JSON.stringify(body));
}

function createLocalIpcServer({
    secret,
    port,
    host = '127.0.0.1',
    statusProvider,
    pairRequester,
    pairStatusProvider
}) {
    if (host !== '127.0.0.1') {
        throw new Error('Local IPC must bind only to loopback.');
    }
    if (!secret || secret.length < 32) {
        throw new Error('IPC_SECRET must contain at least 32 characters.');
    }
    const paths = getInstancePaths();
    if (!paths.managed || !paths.instanceId) {
        throw new Error('Local IPC is only enabled for a managed instance.');
    }
    if (!process.env.OWNER_ID) {
        throw new Error('OWNER_ID is required for managed IPC.');
    }

    const nonceCache = new Map();
    const replayWindowMs = 60 * 1000;
    const replayCacheCleanup = setInterval(() => {
        const cutoff = Date.now() - replayWindowMs;
        for (const [nonce, seenAt] of nonceCache.entries()) {
            if (seenAt < cutoff) nonceCache.delete(nonce);
        }
    }, replayWindowMs);
    replayCacheCleanup.unref();

    const server = http.createServer(async (req, res) => {
        req.setTimeout(5000);
        res.setTimeout(5000);

        if (req.headers['content-type'] &&
            !String(req.headers['content-type']).toLowerCase().startsWith('application/json')) {
            return sendJson(res, 415, { ok: false, error: 'Unsupported media type' });
        }

        const authorization = req.headers.authorization || '';
        const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
        if (!timingSafeEqualText(bearer, secret)) {
            return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
        }

        const suppliedInstanceId = req.headers['x-instance-id'];
        if (!timingSafeEqualText(suppliedInstanceId, paths.instanceId)) {
            return sendJson(res, 403, { ok: false, error: 'Instance authorization mismatch' });
        }

        const suppliedOwnerId = req.headers['x-owner-id'];
        if (!timingSafeEqualText(suppliedOwnerId, process.env.OWNER_ID)) {
            return sendJson(res, 403, { ok: false, error: 'Owner authorization mismatch' });
        }

        const timestamp = Number.parseInt(String(req.headers['x-request-timestamp'] || ''), 10);
        const nonce = String(req.headers['x-request-nonce'] || '');
        if (!Number.isFinite(timestamp) || Math.abs(Date.now() - timestamp) > replayWindowMs) {
            return sendJson(res, 401, { ok: false, error: 'Expired or invalid request timestamp' });
        }
        if (!/^[a-f0-9]{16,64}$/i.test(nonce)) {
            return sendJson(res, 400, { ok: false, error: 'Invalid request nonce' });
        }
        if (nonceCache.has(nonce)) {
            return sendJson(res, 409, { ok: false, error: 'Replay detected' });
        }
        nonceCache.set(nonce, Date.now());

        try {
            if (req.method === 'GET' && req.url === '/status') {
                return sendJson(res, 200, { ok: true, data: await statusProvider() });
            }
            if (req.method === 'GET' && req.url === '/pair/status') {
                return sendJson(res, 200, { ok: true, data: await pairStatusProvider() });
            }
            if (req.method === 'POST' && req.url === '/pair') {
                const body = await readJson(req);
                if (!body || Array.isArray(body) ||
                    typeof body !== 'object' ||
                    Object.keys(body).some(key => key !== 'phoneNumber')) {
                    return sendJson(res, 400, { ok: false, error: 'Invalid request body' });
                }
                if (typeof body.phoneNumber !== 'string' ||
                    !/^\d{7,15}$/.test(body.phoneNumber)) {
                    return sendJson(res, 400, { ok: false, error: 'Invalid phone number' });
                }
                if (typeof pairRequester !== 'function') {
                    return sendJson(res, 501, { ok: false, error: 'Live pairing bridge unavailable' });
                }
                return sendJson(res, 200, { ok: true, data: await pairRequester(body.phoneNumber) });
            }
            return sendJson(res, 404, { ok: false, error: 'Not found' });
        } catch (error) {
            return sendJson(res, 400, { ok: false, error: 'Invalid IPC request' });
        }
    });

    server.requestTimeout = 5000;
    server.headersTimeout = 6000;
    server.maxHeadersCount = 30;
    server.listen(port, '127.0.0.1');
    const closeOriginal = server.close.bind(server);
    server.close = callback => {
        clearInterval(replayCacheCleanup);
        return closeOriginal(callback);
    };
    return server;
}

module.exports = { createLocalIpcServer, timingSafeEqualText, readJson };
