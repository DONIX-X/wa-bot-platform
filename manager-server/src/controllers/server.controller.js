'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { parseBoundedInt } = require('../utils/validators');

function createServerController({ config, authService, repos, eventBus, instanceService }) {
  return {
    health(_req, res) {
      res.json({
        ok: true,
        service: 'wa-bot-manager-server',
        version: '0.3.0',
        status: 'healthy',
        integrationMode: config.botIntegrationMode,
        authConfigured: authService.isConfigured(),
        database: 'sqlite',
        schemaVersion: repos.getSchemaVersion(),
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    },

    status: asyncHandler(async (req, res) => {
      const isAdmin = req.user.role === 'admin';
      res.json({
        ok: true,
        data: {
          service: 'wa-bot-manager-server',
          version: '0.3.0',
          nodeVersion: process.version,
          environment: config.nodeEnv,
          host: config.host,
          port: config.port,
          uptimeSeconds: Math.floor(process.uptime()),
          integrationMode: config.botIntegrationMode,
          liveControlEnabled: config.enableLiveBotControl,
          database: {
            engine: 'node:sqlite',
            schemaVersion: repos.getSchemaVersion(),
          },
          dashboard: instanceService.getDashboardCounts(req.user),
          ...(isAdmin
            ? {
                allowedPm2Processes: config.allowedPm2Processes,
                activeSessions: repos.countActiveSessions(),
                activeSseClients: eventBus.clientCount,
              }
            : {}),
          protectedBotPolicy: 'READ_ONLY_UNTOUCHED',
        },
      });
    }),

    audit: asyncHandler(async (req, res) => {
      const limit = parseBoundedInt(req.query.limit, 50, 1, 500);
      const entries = repos.getAuditEvents(limit);
      res.json({ ok: true, data: { count: entries.length, entries } });
    }),
  };
}

module.exports = { createServerController };
