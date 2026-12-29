'use strict';

const express = require('express');

function createConnectionRoutes({ connectionController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.get('/status', connectionController.status);
  return router;
}

module.exports = { createConnectionRoutes };
