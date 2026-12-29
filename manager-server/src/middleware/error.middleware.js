'use strict';

const { HttpError } = require('../utils/httpError');

function notFoundHandler(req, _res, next) {
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}

function createErrorHandler({ logger, nodeEnv }) {
  return function errorHandler(err, req, res, _next) {
    // Handle malformed JSON payloads from express.json()
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({
        ok: false,
        error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
      });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({
        ok: false,
        error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body exceeds allowed size limit' },
      });
    }

    const isHttpError = err instanceof HttpError;
    const statusCode = isHttpError ? err.statusCode : 500;
    const code = isHttpError ? err.code : 'INTERNAL_ERROR';
    const message = isHttpError
      ? err.message
      : nodeEnv === 'production'
        ? 'Internal server error'
        : err.message || 'Internal server error';

    if (statusCode >= 500) {
      logger.error('Unhandled request error', {
        method: req.method,
        path: req.originalUrl,
        error: err.message,
      });
    }

    return res.status(statusCode).json({
      ok: false,
      error: {
        code,
        message,
        ...(isHttpError && err.details !== undefined ? { details: err.details } : {}),
      },
    });
  };
}

module.exports = { notFoundHandler, createErrorHandler };
