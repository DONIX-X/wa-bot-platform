'use strict';

const express = require('express');

function createMonitorRoutes({ monitorController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.get('/resources', monitorController.resources);
  router.get('/events', monitorController.events);
  return router;
}

module.exports = { createMonitorRoutes };
