'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const { HttpError } = require('../utils/httpError');
const { parseBoundedInt } = require('../utils/validators');

function createMonitorController({ resourceGuard, eventBus, repos }) {
  return {
    resources: asyncHandler(async (req, res) => {
      const evaluation = resourceGuard.evaluate();
      const historyLimit = parseBoundedInt(req.query.historyLimit, 15, 0, 120);
      const history = historyLimit > 0 ? repos.getResourceSnapshots(historyLimit) : [];
      res.json({
        ok: true,
        data: {
          ...evaluation.metrics,
          activeInstances: evaluation.activeInstances,
          canDeployAnother: evaluation.canDeploy,
          deployBlockReasons: evaluation.reasons,
          limits: evaluation.limits,
          history,
        },
      });
    }),

    events(req, res, next) {
      if (!eventBus.canAccept()) {
        return next(
          new HttpError(429, 'Maximum concurrent event stream clients reached', 'SSE_LIMIT_REACHED')
        );
      }

      const evaluation = resourceGuard.evaluate();
      eventBus.attach(
        req,
        res,
        { uid: req.user.uid, role: req.user.role },
        {
          type: 'connected',
          data: {
            message: 'Subscribed to manager live updates',
            activeInstances: evaluation.activeInstances,
            resources: evaluation.metrics,
            timestamp: new Date().toISOString(),
          },
        }
      );
      return undefined;
    },
  };
}

module.exports = { createMonitorController };
