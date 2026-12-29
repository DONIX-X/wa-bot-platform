'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { HttpError } = require('../utils/httpError');
const { assertPlainObject, assertAllowedKeys } = require('../utils/validators');

const ALLOWED_KEYS = new Set([
  'botLabel',
  'metricsPollIntervalSec',
  'logRetentionLines',
  'notifyOnCrash',
]);

function createSettingsController({ repos }) {
  return {
    get: asyncHandler(async (_req, res) => {
      res.json({ ok: true, data: repos.getSettings() });
    }),

    update: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, ALLOWED_KEYS, 'settings');

      const patch = {};
      if (req.body.botLabel !== undefined) {
        if (
          typeof req.body.botLabel !== 'string' ||
          req.body.botLabel.trim().length === 0 ||
          req.body.botLabel.trim().length > 40
        ) {
          throw new HttpError(
            400,
            'botLabel must be a non-empty string up to 40 characters',
            'INVALID_INPUT'
          );
        }
        patch.botLabel = req.body.botLabel.trim();
      }
      if (req.body.metricsPollIntervalSec !== undefined) {
        const val = Number(req.body.metricsPollIntervalSec);
        if (!Number.isInteger(val) || val < 2 || val > 300) {
          throw new HttpError(
            400,
            'metricsPollIntervalSec must be an integer between 2 and 300',
            'INVALID_INPUT'
          );
        }
        patch.metricsPollIntervalSec = val;
      }
      if (req.body.logRetentionLines !== undefined) {
        const val = Number(req.body.logRetentionLines);
        if (!Number.isInteger(val) || val < 50 || val > 2000) {
          throw new HttpError(
            400,
            'logRetentionLines must be an integer between 50 and 2000',
            'INVALID_INPUT'
          );
        }
        patch.logRetentionLines = val;
      }
      if (req.body.notifyOnCrash !== undefined) {
        if (typeof req.body.notifyOnCrash !== 'boolean') {
          throw new HttpError(400, 'notifyOnCrash must be a boolean', 'INVALID_INPUT');
        }
        patch.notifyOnCrash = req.body.notifyOnCrash;
      }

      const updated = repos.updateSettings(patch);
      repos.recordAudit('settings.update', req.user.username, patch);
      res.json({ ok: true, data: updated });
    }),
  };
}

module.exports = { createSettingsController };
