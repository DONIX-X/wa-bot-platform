'use strict';

const { HttpError } = require('../utils/httpError');

function createAuthMiddleware(authService) {
  return function requireAuth(req, _res, next) {
    const header = req.headers.authorization;
    if (!header || typeof header !== 'string' || !header.startsWith('Bearer ')) {
      return next(new HttpError(401, 'Missing or malformed Authorization header', 'UNAUTHORIZED'));
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      return next(new HttpError(401, 'Missing bearer token', 'UNAUTHORIZED'));
    }

    try {
      req.user = authService.verifyToken(token);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { createAuthMiddleware };
