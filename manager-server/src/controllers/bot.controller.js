'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { assertPlainObject, assertAllowedKeys } = require('../utils/validators');

const PAIR_KEYS = new Set(['phoneNumber']);

function createBotController({ botAdapter }) {
  return {
    status: asyncHandler(async (_req, res) => {
      const data = await botAdapter.getStatus();
      res.json({ ok: true, data });
    }),

    pair: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, PAIR_KEYS, 'pair');
      const data = botAdapter.requestPairing(req.body.phoneNumber, req.user.username);
      res.status(201).json({ ok: true, data });
    }),

    pairStatus: asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: botAdapter.getPairingStatus() });
    }),
  };
}

module.exports = { createBotController };
