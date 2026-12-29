'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { assertPlainObject, assertAllowedKeys } = require('../utils/validators');

const CREATE_USER_KEYS = new Set(['username', 'password', 'role']);

function createUserController({ userService }) {
  return {
    list: asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: userService.listUsers() });
    }),

    create: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, CREATE_USER_KEYS, 'user');
      const user = userService.createUser(req.body, req.user.username);
      res.status(201).json({ ok: true, data: { user, capacity: userService.getCapacitySummary() } });
    }),

    remove: asyncHandler(async (req, res) => {
      const result = userService.deleteUser(req.params.id, req.user);
      res.json({ ok: true, data: { ...result, capacity: userService.getCapacitySummary() } });
    }),
  };
}

module.exports = { createUserController };
