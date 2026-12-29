'use strict';

const express = require('express');

function createDeploymentRoutes({ deploymentController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth);
  router.post('/deploy', deploymentController.deploy);
  router.post('/stop', deploymentController.stop);
  router.post('/restart', deploymentController.restart);
  router.get('/logs', deploymentController.logs);
  router.get('/history', deploymentController.history);
  return router;
}

module.exports = { createDeploymentRoutes };
