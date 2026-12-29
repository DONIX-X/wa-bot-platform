'use strict';

const express = require('express');
const { requireRole } = require('../middleware/rbac.middleware');

function createServerRoutes({ serverController, requireAuth }) {
  const router = express.Router();
  router.get('/health', serverController.health);
  router.get('/status', requireAuth, serverController.status);
  router.get('/audit', requireAuth, requireRole('admin'), serverController.audit);
  return router;
}

module.exports = { createServerRoutes };
