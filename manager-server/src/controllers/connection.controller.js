'use strict';

const { asyncHandler } = require('../utils/asyncHandler');

function createConnectionController({ connectionService }) {
  return {
    status: asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: connectionService.getStatus() });
    }),
  };
}

module.exports = { createConnectionController };
