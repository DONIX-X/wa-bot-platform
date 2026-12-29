'use strict';

const { HttpError } = require('../utils/httpError');

function requireRole(...allowedRoles) {
  return function checkRole(req, _res, next) {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return next(new HttpError(403, 'Insufficient permissions for this resource', 'FORBIDDEN'));
    }
    return next();
  };
}

function createInstanceAccessMiddleware(repos) {
  return function requireInstanceAccess(req, _res, next) {
    const instanceId = req.params.id;
    const instance = repos.getInstanceById(instanceId);
    if (!instance) {
      return next(new HttpError(404, `Instance '${instanceId}' not found`, 'INSTANCE_NOT_FOUND'));
    }
    const isAdmin = req.user && req.user.role === 'admin';
    const isOwner = req.user && instance.ownerId === req.user.uid;
    if (!isAdmin && !isOwner) {
      return next(new HttpError(403, 'You do not have access to this bot instance', 'FORBIDDEN'));
    }
    req.instance = instance;
    return next();
  };
}

module.exports = { requireRole, createInstanceAccessMiddleware };
