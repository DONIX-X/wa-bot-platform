'use strict';

const express = require('express');

function createInstanceRoutes({ instanceController, requireAuth, requireInstanceAccess }) {
  const router = express.Router();
  router.use(requireAuth);

  router.get('/', instanceController.list);
  router.post('/', instanceController.create);

  router.get('/:id', requireInstanceAccess, instanceController.get);
  router.delete('/:id', requireInstanceAccess, instanceController.remove);

  router.post('/:id/pair', requireInstanceAccess, instanceController.pair);
  router.get('/:id/pair/status', requireInstanceAccess, instanceController.pairStatus);

  router.post('/:id/deploy', requireInstanceAccess, instanceController.deploy);
  router.post('/:id/stop', requireInstanceAccess, instanceController.stop);
  router.post('/:id/restart', requireInstanceAccess, instanceController.restart);

  router.get('/:id/logs', requireInstanceAccess, instanceController.logs);
  router.get('/:id/history', requireInstanceAccess, instanceController.history);
  router.get('/:id/config', requireInstanceAccess, instanceController.getConfig);
  router.patch('/:id/config', requireInstanceAccess, instanceController.updateConfig);

  return router;
}

module.exports = { createInstanceRoutes };
