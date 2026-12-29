'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { HttpError } = require('../utils/httpError');

function deriveBotIpcSecret(jwtSecret, instanceId, ownerId) {
  if (!jwtSecret || String(jwtSecret).length < 32) {
    throw new Error('JWT_SECRET is required to derive a Bot IPC secret.');
  }
  return crypto.createHmac('sha256', String(jwtSecret))
    .update(`wa-bot-ipc:${instanceId}:${ownerId}`)
    .digest('hex');
}

class BotIpcClient {
  constructor({ secret, instanceId, ownerId, port, timeoutMs = 5000 }) {
    if (!secret || String(secret).length < 32) {
      throw new Error('Bot IPC secret must contain at least 32 characters.');
    }
    if (!instanceId || !ownerId || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Bot IPC instance, owner and port configuration is invalid.');
    }
    this.secret = String(secret);
    this.instanceId = String(instanceId);
    this.ownerId = String(ownerId);
    this.port = port;
    this.timeoutMs = timeoutMs;
  }

  request(method, url, body = null) {
    return new Promise((resolve, reject) => {
      const payload = body === null ? null : JSON.stringify(body);
      const headers = {
        Authorization: `Bearer ${this.secret}`,
        'x-instance-id': this.instanceId,
        'x-owner-id': this.ownerId,
        'x-request-timestamp': String(Date.now()),
        'x-request-nonce': crypto.randomBytes(16).toString('hex'),
        Accept: 'application/json',
      };
      if (payload !== null) {
        headers['content-type'] = 'application/json';
        headers['content-length'] = Buffer.byteLength(payload);
      }

      const req = http.request(
        {
          host: '127.0.0.1',
          port: this.port,
          method,
          path: url,
          headers,
          timeout: this.timeoutMs,
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            raw += chunk;
            if (raw.length > 64 * 1024) res.destroy();
          });
          res.on('end', () => {
            let parsed;
            try {
              parsed = raw ? JSON.parse(raw) : {};
            } catch {
              return reject(new HttpError(502, 'Bot IPC returned invalid JSON', 'IPC_INVALID_RESPONSE'));
            }
            if (res.statusCode >= 400) {
              return reject(
                new HttpError(
                  502,
                  'Bot IPC request failed',
                  parsed.error === 'Unauthorized' ? 'IPC_AUTH_FAILED' : 'IPC_REQUEST_FAILED'
                )
              );
            }
            resolve(parsed);
          });
        }
      );

      req.setTimeout(this.timeoutMs, () => {
        req.destroy(new HttpError(504, 'Bot IPC request timed out', 'IPC_TIMEOUT'));
      });
      req.on('error', (error) => {
        if (error instanceof HttpError) reject(error);
        else reject(new HttpError(502, 'Bot IPC is unavailable', 'IPC_UNAVAILABLE'));
      });
      if (payload !== null) req.write(payload);
      req.end();
    });
  }

  getStatus() {
    return this.request('GET', '/status');
  }

  getPairStatus() {
    return this.request('GET', '/pair/status');
  }

  requestPairing(phoneNumber) {
    return this.request('POST', '/pair', { phoneNumber });
  }
}

module.exports = { BotIpcClient, deriveBotIpcSecret };
