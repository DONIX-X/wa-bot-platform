'use strict';

const express = require('express');
const { createAuthRoutes } = require('./auth.routes');
const { createUserRoutes } = require('./user.routes');
const { createInstanceRoutes } = require('./instance.routes');
const { createServerRoutes } = require('./server.routes');
const { createBotRoutes } = require('./bot.routes');
const { createDeploymentRoutes } = require('./deployment.routes');
const { createMonitorRoutes } = require('./monitor.routes');
const { createConnectionRoutes } = require('./connection.routes');
const { createSettingsRoutes } = require('./settings.routes');
const { requireRole } = require('../middleware/rbac.middleware');

function createApiRouter({ controllers, requireAuth, requireInstanceAccess, authRateLimit }) {
  const router = express.Router();

  router.use('/auth', createAuthRoutes({ authController: controllers.auth, requireAuth, authRateLimit }));
  router.use('/users', createUserRoutes({ userController: controllers.user, requireAuth }));
  router.use(
    '/instances',
    createInstanceRoutes({ instanceController: controllers.instance, requireAuth, requireInstanceAccess })
  );
  router.use('/server', createServerRoutes({ serverController: controllers.server, requireAuth }));
  router.use('/monitor', createMonitorRoutes({ monitorController: controllers.monitor, requireAuth }));
  router.use('/connection', createConnectionRoutes({ connectionController: controllers.connection, requireAuth }));
  router.use('/settings', createSettingsRoutes({ settingsController: controllers.settings, requireAuth }));

  // Single-bot compatibility routes restricted to administrators only
  router.use('/bot', requireAuth, requireRole('admin'), createBotRoutes({ botController: controllers.bot, requireAuth }));
  router.use(
    '/deployment',
    requireAuth,
    requireRole('admin'),
    createDeploymentRoutes({ deploymentController: controllers.deployment, requireAuth })
  );

  return router;
}

module.exports = { createApiRouter };
