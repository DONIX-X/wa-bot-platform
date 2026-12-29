'use strict';

const crypto = require('node:crypto');
const { HttpError } = require('../utils/httpError');

const PLACEHOLDER_SECRETS = new Set(['', 'change-me-to-a-long-random-secret']);

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function safeEqualHex(aHex, bHex) {
  if (typeof aHex !== 'string' || typeof bHex !== 'string') return false;
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyScryptHash(password, storedValue) {
  const parts = String(storedValue || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, storedHash] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return safeEqualHex(derived, storedHash);
}

class AuthService {
  constructor({ config, repos }) {
    this.config = config;
    this.repos = repos;

    if (this.config.adminPasswordHash && this.config.adminPasswordHash.startsWith('scrypt$')) {
      this.repos.upsertManagerAccount({
        username: this.config.adminUsername,
        passwordHash: this.config.adminPasswordHash,
        role: 'admin',
      });
    }
  }

  isConfigured() {
    const hasSecret =
      Boolean(this.config.jwtSecret) &&
      !PLACEHOLDER_SECRETS.has(this.config.jwtSecret) &&
      this.config.jwtSecret.length >= 16;
    const account = this.repos.getAccountByUsername(this.config.adminUsername);
    return hasSecret && Boolean(account && account.is_active === 1);
  }

  _sign(data) {
    return crypto
      .createHmac('sha256', this.config.jwtSecret)
      .update(data)
      .digest('base64url');
  }

  _issueSessionToken(account, { clientIp = null, userAgent = null } = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + this.config.tokenTtlSeconds;
    const jti = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(expSec * 1000).toISOString();

    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        jti,
        sub: account.username,
        uid: account.id,
        role: account.role,
        iat: nowSec,
        exp: expSec,
      })
    );
    const signature = this._sign(`${header}.${payload}`);

    this.repos.createAuthSession({
      jti,
      accountId: account.id,
      clientIp,
      userAgent,
      expiresAt,
    });

    return {
      token: `${header}.${payload}.${signature}`,
      expiresIn: this.config.tokenTtlSeconds,
      expiresAt,
    };
  }

  login(username, password, meta = {}) {
    if (!this.isConfigured()) {
      throw new HttpError(
        503,
        'Authentication is not configured. Set JWT_SECRET (>=16 chars) and ADMIN_PASSWORD_HASH.',
        'AUTH_NOT_CONFIGURED'
      );
    }

    if (!username || !password) {
      throw new HttpError(400, 'Username and password are required', 'INVALID_INPUT');
    }

    const account = this.repos.getAccountByUsername(String(username).trim());
    if (!account || account.is_active !== 1) {
      // Run dummy scrypt work to reduce user-enumeration timing differences.
      verifyScryptHash(String(password), 'scrypt$0000000000000000$' + '00'.repeat(64));
      throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
    }

    if (account.locked_until && Date.now() < Date.parse(account.locked_until)) {
      throw new HttpError(
        429,
        'Account temporarily locked due to too many failed attempts',
        'ACCOUNT_LOCKED',
        { lockedUntil: account.locked_until }
      );
    }

    if (!verifyScryptHash(String(password), account.password_hash)) {
      const failure = this.repos.recordLoginFailure(
        account.id,
        this.config.maxFailedLogins,
        this.config.lockoutSeconds
      );
      this.repos.recordAudit('auth.login_failed', account.username, {
        failedLoginCount: failure.failedLoginCount,
        locked: Boolean(failure.lockedUntil),
      });
      throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
    }

    this.repos.recordLoginSuccess(account.id);
    const issued = this._issueSessionToken(account, meta);
    this.repos.recordAudit('auth.login', account.username, { clientIp: meta.clientIp || null });

    return {
      user: { username: account.username, role: account.role },
      ...issued,
    };
  }

  logout(userPayload) {
    if (userPayload && userPayload.jti) {
      this.repos.revokeAuthSession(userPayload.jti);
      this.repos.recordAudit('auth.logout', userPayload.username);
    }
    return { loggedOut: true };
  }

  refresh(userPayload, meta = {}) {
    const account = this.repos.getAccountByUsername(userPayload.username);
    if (!account || account.is_active !== 1) {
      throw new HttpError(401, 'Account no longer active', 'UNAUTHORIZED');
    }
    if (userPayload.jti) {
      this.repos.revokeAuthSession(userPayload.jti);
    }
    const issued = this._issueSessionToken(account, meta);
    this.repos.recordAudit('auth.refresh', account.username);
    return {
      user: { username: account.username, role: account.role },
      ...issued,
    };
  }

  verifyToken(token) {
    if (!this.isConfigured()) {
      throw new HttpError(503, 'Authentication is not configured', 'AUTH_NOT_CONFIGURED');
    }

    const parts = String(token).split('.');
    if (parts.length !== 3) {
      throw new HttpError(401, 'Invalid token format', 'INVALID_TOKEN');
    }

    const [headerB64, payloadB64, signature] = parts;
    const expectedSig = this._sign(`${headerB64}.${payloadB64}`);
    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new HttpError(401, 'Invalid token signature', 'INVALID_TOKEN');
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(payloadB64));
    } catch {
      throw new HttpError(401, 'Invalid token payload', 'INVALID_TOKEN');
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || nowSec >= payload.exp) {
      throw new HttpError(401, 'Token has expired', 'TOKEN_EXPIRED');
    }

    if (!payload.jti) {
      throw new HttpError(401, 'Invalid token identifier', 'INVALID_TOKEN');
    }

    const session = this.repos.getAuthSession(payload.jti);
    if (!session) {
      throw new HttpError(401, 'Session not found', 'INVALID_TOKEN');
    }
    if (session.revoked_at) {
      throw new HttpError(401, 'Token has been revoked', 'TOKEN_REVOKED');
    }
    if (Date.now() >= Date.parse(session.expires_at)) {
      throw new HttpError(401, 'Token has expired', 'TOKEN_EXPIRED');
    }

    return {
      jti: payload.jti,
      uid: payload.uid,
      username: payload.sub,
      role: payload.role || 'admin',
      exp: payload.exp,
      expiresAt: session.expires_at,
    };
  }
}

module.exports = { AuthService, verifyScryptHash };
