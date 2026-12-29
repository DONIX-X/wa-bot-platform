'use strict';

const { asyncHandler } = require('../utils/asyncHandler');
const {
  assertPlainObject,
  assertAllowedKeys,
  assertExplicitConfirm,
  parseBoundedInt,
} = require('../utils/validators');

const CREATE_KEYS = new Set(['name', 'ownerId']);
const PAIR_KEYS = new Set(['phoneNumber']);
const ACTION_KEYS = new Set(['confirm']);
const CONFIG_KEYS = new Set(['botName', 'commandMode', 'maxMemoryMb']);

function createInstanceController({ instanceService, repos }) {
  return {
    list: asyncHandler(async (req, res) => {
      res.json({ ok: true, data: instanceService.listInstances(req.user) });
    }),

    create: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, CREATE_KEYS, 'instance');
      const instance = instanceService.createInstance(req.body, req.user);
      res.status(201).json({ ok: true, data: instance });
    }),

    get: asyncHandler(async (req, res) => {
      const data = await instanceService.getInstanceDetails(req.instance);
      res.json({ ok: true, data });
    }),

    remove: asyncHandler(async (req, res) => {
      const data = instanceService.deleteInstance(req.instance, req.user);
      res.json({ ok: true, data });
    }),

    pair: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, PAIR_KEYS, 'pair');
      const data = instanceService.requestPairing(req.instance, req.body.phoneNumber, req.user);
      res.status(201).json({ ok: true, data });
    }),

    pairStatus: asyncHandler(async (req, res) => {
      res.json({ ok: true, data: instanceService.getPairingStatus(req.instance) });
    }),

    deploy: asyncHandler(async (req, res) => {
      assertExplicitConfirm(req.body, 'deploy this bot instance');
      assertAllowedKeys(req.body, ACTION_KEYS, 'deploy');
      const data = await instanceService.deployInstance(req.instance, req.user);
      res.json({ ok: true, data });
    }),

    stop: asyncHandler(async (req, res) => {
      assertExplicitConfirm(req.body, 'stop this bot instance');
      assertAllowedKeys(req.body, ACTION_KEYS, 'stop');
      const data = await instanceService.stopInstance(req.instance, req.user);
      res.json({ ok: true, data });
    }),

    restart: asyncHandler(async (req, res) => {
      assertExplicitConfirm(req.body, 'restart this bot instance');
      assertAllowedKeys(req.body, ACTION_KEYS, 'restart');
      const data = await instanceService.restartInstance(req.instance, req.user);
      res.json({ ok: true, data });
    }),

    logs: asyncHandler(async (req, res) => {
      const limit = parseBoundedInt(req.query.limit, 100, 1, 200);
      const data = await instanceService.getInstanceLogs(req.instance, limit);
      res.json({ ok: true, data });
    }),

    history: asyncHandler(async (req, res) => {
      const limit = parseBoundedInt(req.query.limit, 50, 1, 200);
      const entries = repos.getDeploymentHistory({ instanceId: req.instance.id, limit });
      res.json({ ok: true, data: { instanceId: req.instance.id, count: entries.length, entries } });
    }),

    getConfig: asyncHandler(async (req, res) => {
      res.json({ ok: true, data: instanceService.getInstanceConfig(req.instance) });
    }),

    updateConfig: asyncHandler(async (req, res) => {
      assertPlainObject(req.body);
      assertAllowedKeys(req.body, CONFIG_KEYS, 'instance config');
      const data = instanceService.updateInstanceConfig(req.instance, req.body, req.user);
      res.json({ ok: true, data });
    }),
  };
}

module.exports = { createInstanceController };
