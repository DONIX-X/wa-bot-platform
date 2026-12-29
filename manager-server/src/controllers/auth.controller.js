'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { assertPlainObject, assertAllowedKeys } = require('../utils/validators');

const LOGIN_KEYS = new Set(['username', 'password', 'clientLabel']);

function createAuthController({ authService, repos }) {
  return {
    login: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, LOGIN_KEYS, 'login');
      const { username, password, clientLabel = 'unknown-client' } = req.body;
      const result = authService.login(username, password, {
        clientIp: req.ip || req.socket?.remoteAddress || null,
        userAgent: req.headers['user-agent'] || null,
      });

      const remoteIp = req.ip || req.socket?.remoteAddress || null;
      const connectionType =
        remoteIp && (remoteIp.includes('127.0.0.1') || remoteIp === '::1')
          ? 'loopback'
          : remoteIp && remoteIp.includes('100.')
            ? 'tailscale'
            : 'local_network';

      repos.recordConnection({
        clientLabel: String(clientLabel).slice(0, 80),
        connectionType,
        remoteAddress: remoteIp,
      });

      res.json({ ok: true, data: result });
    }),

    logout: asyncHandler(async (req, res) => {
      const data = authService.logout(req.user);
      res.json({ ok: true, data });
    }),

    status: asyncHandler(async (req, res) => {
      res.json({
        ok: true,
        data: {
          authenticated: true,
          user: {
            username: req.user.username,
            role: req.user.role,
          },
          expiresAt: req.user.expiresAt,
          activeSessions: repos.countActiveSessions(),
        },
      });
    }),

    refresh: asyncHandler(async (req, res) => {
      const data = authService.refresh(req.user, {
        clientIp: req.ip || req.socket?.remoteAddress || null,
        userAgent: req.headers['user-agent'] || null,
      });
      res.json({ ok: true, data });
    }),
  };
}

module.exports = { createAuthController };
