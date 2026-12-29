'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const {
  assertAllowedKeys,
  assertExplicitConfirm,
  parseBoundedInt,
} = require('../utils/validators');

const DEPLOY_KEYS = new Set(['confirm', 'processName']);

function createDeploymentController({ config, pm2Adapter, repos, logService, eventBus }) {
  function resolveProcessName(body) {
    return body.processName ? String(body.processName).trim() : config.pm2ProcessName;
  }

  async function runAction(actionName, req, res, fn) {
    assertExplicitConfirm(req.body, `${actionName} the bot process`);
    assertAllowedKeys(req.body, DEPLOY_KEYS, actionName);
    const processName = resolveProcessName(req.body);
    const status = await fn(processName);
    const record = repos.recordDeployment({
      action: actionName,
      processName,
      mode: pm2Adapter.mode,
      status: 'completed',
      requestedBy: req.user.username,
      summary: `${actionName} completed in ${pm2Adapter.mode} mode`,
    });
    repos.recordAudit(`deployment.${actionName}`, req.user.username, {
      processName,
      mode: pm2Adapter.mode,
      deploymentId: record.id,
    });
    eventBus.emit('deployment_update', { action: actionName, processName, state: status.status });
    res.json({ ok: true, data: { process: status, deployment: record } });
  }

  return {
    deploy: asyncHandler(async (req, res) => {
      await runAction('deploy', req, res, (name) => pm2Adapter.deploy(name));
    }),

    stop: asyncHandler(async (req, res) => {
      await runAction('stop', req, res, (name) => pm2Adapter.stop(name));
    }),

    restart: asyncHandler(async (req, res) => {
      await runAction('restart', req, res, (name) => pm2Adapter.restart(name));
    }),

    logs: asyncHandler(async (req, res) => {
      const limit = parseBoundedInt(req.query.limit, 100, 1, 300);
      const source = String(req.query.source || 'all').toLowerCase();
      const level = req.query.level ? String(req.query.level).toLowerCase() : null;
      const entries =
        source === 'pm2'
          ? await pm2Adapter.getLogs(config.pm2ProcessName, limit)
          : logService.getLogs({ source, limit, level });
      res.json({ ok: true, data: { source, count: entries.length, entries } });
    }),

    history: asyncHandler(async (req, res) => {
      const limit = parseBoundedInt(req.query.limit, 50, 1, 300);
      const entries = repos.getDeploymentHistory(limit);
      res.json({ ok: true, data: { count: entries.length, entries } });
    }),
  };
}

module.exports = { createDeploymentController };
