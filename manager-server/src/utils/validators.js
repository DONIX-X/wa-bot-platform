'use strict';

const { HttpError } = require('./httpError');

const PHONE_REGEX = /^\d{7,15}$/;

function assertPlainObject(value, message = 'Request body must be a JSON object') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, message, 'INVALID_INPUT');
  }
}

function assertAllowedKeys(obj, allowedKeys, context = 'payload') {
  const unknown = Object.keys(obj).filter((key) => !allowedKeys.has(key));
  if (unknown.length > 0) {
    throw new HttpError(
      400,
      `Unsupported ${context} keys: ${unknown.join(', ')}`,
      'INVALID_INPUT'
    );
  }
}

function parsePhoneNumber(raw) {
  const cleaned = String(raw || '').replace(/[^\d]/g, '');
  if (!PHONE_REGEX.test(cleaned)) {
    throw new HttpError(
      400,
      'phoneNumber must contain 7 to 15 digits including country code',
      'INVALID_INPUT'
    );
  }
  return cleaned;
}

function maskPhoneNumber(phone) {
  if (!phone || phone.length < 4) return '****';
  return `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}`;
}

function assertExplicitConfirm(body, actionLabel) {
  assertPlainObject(body);
  if (body.confirm !== true) {
    throw new HttpError(
      400,
      `Explicit confirmation required: set { "confirm": true } to ${actionLabel}`,
      'CONFIRMATION_REQUIRED'
    );
  }
}

function parseBoundedInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(min, Math.min(parsed, max));
}

module.exports = {
  assertPlainObject,
  assertAllowedKeys,
  parsePhoneNumber,
  maskPhoneNumber,
  assertExplicitConfirm,
  parseBoundedInt,
};
