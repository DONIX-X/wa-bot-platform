'use strict';

const express = require('express');
const { requireRole } = require('../middleware/rbac.middleware');

function createUserRoutes({ userController, requireAuth }) {
  const router = express.Router();
  router.use(requireAuth, requireRole('admin'));
  router.get('/', userController.list);
  router.post('/', userController.create);
  router.delete('/:id', userController.remove);
  return router;
}

module.exports = { createUserRoutes };
