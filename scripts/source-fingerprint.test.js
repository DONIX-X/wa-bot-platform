'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generateManifest, verify } = require('./source-fingerprint');

test('source fingerprint detects modified source and ignores runtime data', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-source-fingerprint-'));
  const source = path.join(root, 'bot-source');
  fs.mkdirSync(path.join(source, 'session'), { recursive: true });
  fs.mkdirSync(path.join(source, 'data'), { recursive: true });
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'index.js'), 'module.exports = {};\n');
  fs.writeFileSync(path.join(source, 'session', 'creds.json'), 'DO_NOT_HASH');
  fs.writeFileSync(path.join(source, 'data', 'runtime.json'), 'DO_NOT_HASH');
  fs.writeFileSync(path.join(source, '.env'), 'SECRET=DO_NOT_HASH');

  try {
    const manifest = generateManifest(source);
    const manifestPath = path.join(root, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(Object.hasOwn(manifest.files, 'index.js'), true);
    assert.equal(Object.hasOwn(manifest.files, 'session/creds.json'), false);
    assert.equal(Object.hasOwn(manifest.files, 'data/runtime.json'), false);
    assert.equal(Object.hasOwn(manifest.files, '.env'), false);

    assert.equal(verify(source, manifestPath).valid, true);
    fs.writeFileSync(path.join(source, 'index.js'), 'module.exports = { modified: true };\n');
    const changed = verify(source, manifestPath);
    assert.equal(changed.valid, false);
    assert.equal(changed.mismatches.includes('index.js'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
