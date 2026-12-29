'use strict';

const path = require('node:path');

const PROTECTED_SEGMENTS = [
  'donixbot-md-deploy',
  'baileys_store.json',
  'pairing_sessions',
  'auth_info',
];

function normalizeForCompare(targetPath) {
  return path.resolve(targetPath).replace(/\\/g, '/').toLowerCase();
}

function isInsideProtectedBotPath(candidatePath, protectedBotDir) {
  const normalizedCandidate = normalizeForCompare(candidatePath);

  if (protectedBotDir) {
    const normalizedBotDir = normalizeForCompare(protectedBotDir);
    if (
      normalizedCandidate === normalizedBotDir ||
      normalizedCandidate.startsWith(`${normalizedBotDir}/`)
    ) {
      return true;
    }
  }

  const parts = normalizedCandidate.split('/');
  if (parts.includes('session')) {
    return true;
  }

  return PROTECTED_SEGMENTS.some((segment) => normalizedCandidate.includes(segment));
}

function assertManagerPathSafe(label, candidatePath, protectedBotDir) {
  if (isInsideProtectedBotPath(candidatePath, protectedBotDir)) {
    throw new Error(
      `Security violation: ${label} (${candidatePath}) must not reside inside the protected WhatsApp bot or session directory.`
    );
  }
}

function assertInstanceDirectoriesSafe(workingDir, sessionDir, protectedBotDir) {
  const normalizedWorkingDir = normalizeForCompare(workingDir);
  const normalizedSessionDir = normalizeForCompare(sessionDir);
  const normalizedBotDir = protectedBotDir ? normalizeForCompare(protectedBotDir) : null;

  if (
    normalizedWorkingDir === normalizedBotDir ||
    normalizedWorkingDir.startsWith(`${normalizedBotDir}/`) ||
    normalizedSessionDir === normalizedBotDir ||
    normalizedSessionDir.startsWith(`${normalizedBotDir}/`)
  ) {
    throw new Error(
      'Security violation: instance directories must not overlap the protected WhatsApp bot directory.'
    );
  }

  if (path.dirname(path.resolve(sessionDir)) !== path.resolve(workingDir)) {
    throw new Error(
      'Security violation: instance session directory must be directly contained by its isolated working directory.'
    );
  }

  for (const segment of PROTECTED_SEGMENTS) {
    if (normalizedWorkingDir.includes(segment) || normalizedSessionDir.includes(segment)) {
      throw new Error(
        'Security violation: instance directories must not use protected WhatsApp source or session paths.'
      );
    }
  }
}

module.exports = {
  isInsideProtectedBotPath,
  assertManagerPathSafe,
  assertInstanceDirectoriesSafe,
};
