'use strict';

const { HttpError } = require('../utils/httpError');

const MAX_TRACKED_KEYS = 2000;

function createRateLimiter({ windowMs = 60000, max = 120 } = {}) {
  const buckets = new Map();

  function prune(now) {
    for (const [key, record] of buckets.entries()) {
      if (now >= record.resetAt) {
        buckets.delete(key);
      }
    }
    if (buckets.size > MAX_TRACKED_KEYS) {
      buckets.clear();
    }
  }

  return function rateLimit(req, res, next) {
    const now = Date.now();
    if (buckets.size > MAX_TRACKED_KEYS / 2) {
      prune(now);
    }

    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let record = buckets.get(key);
    if (!record || now >= record.resetAt) {
      record = { count: 0, resetAt: now + windowMs };
      buckets.set(key, record);
    }

    record.count += 1;
    const remaining = Math.max(0, max - record.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(record.resetAt / 1000)));

    if (record.count > max) {
      return next(new HttpError(429, 'Too many requests, please retry later', 'RATE_LIMITED'));
    }

    return next();
  };
}

module.exports = { createRateLimiter };
