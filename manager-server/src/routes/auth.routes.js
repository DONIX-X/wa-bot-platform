'use strict';

const express = require('express');

function createAuthRoutes({ authController, requireAuth, authRateLimit }) {
  const router = express.Router();
  router.post('/login', authRateLimit, authController.login);
  router.post('/logout', requireAuth, authController.logout);
  router.get('/status', requireAuth, authController.status);
  router.post('/refresh', requireAuth, authController.refresh);
  return router;
}

module.exports = { createAuthRoutes };
