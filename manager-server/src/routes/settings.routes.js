'use strict';

const express = require('express');
const { requireRole } = require('../middleware/rbac.middleware');

function createSettingsRoutes({ settingsController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.get('/', settingsController.get);
  router.patch('/', requireRole('admin'), settingsController.update);
  return router;
}

module.exports = { createSettingsRoutes };
