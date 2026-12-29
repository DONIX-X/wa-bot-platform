'use strict';

const express = require('express');

function createBotRoutes({ botController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.get('/status', botController.status);
  router.post('/pair', botController.pair);
  router.get('/pair/status', botController.pairStatus);
  return router;
}

module.exports = { createBotRoutes };
