'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const EXCLUDED_NAMES = new Set([
  'node_modules',
  '.git',
  'session',
  'pairing_sessions',
  'data',
  'temp',
  'tmp',
  'baileys_store.json',
  '.env',
]);

function shouldExclude(relativePath) {
  const parts = relativePath.split(path.sep);
  return parts.some((part) => EXCLUDED_NAMES.has(part));
}

function walk(root, current, files) {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const absolute = path.join(current, entry.name);
    const relative = path.relative(root, absolute);
    if (shouldExclude(relative)) continue;
    if (entry.isDirectory()) walk(root, absolute, files);
    else if (entry.isFile()) files.push(relative);
  }
}

function generateManifest(sourceDir) {
  const resolved = path.resolve(sourceDir);
  if (resolved.toLowerCase().includes('donixbot-md-deploy')) {
    throw new Error('Production DONIX directory is forbidden.');
  }
  const files = [];
  walk(resolved, resolved, files);
  files.sort();
  const manifest = {
    algorithm: 'sha256',
    fileCount: files.length,
    files: {},
  };
  for (const relative of files) {
    const absolute = path.join(resolved, relative);
    const digest = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    manifest.files[relative.replace(/\\/g, '/')] = digest;
  }
  return manifest;
}

function verify(sourceDir, manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(manifestPath), 'utf8'));
  const generated = generateManifest(sourceDir);
  if (manifest.algorithm !== 'sha256') throw new Error('Unsupported fingerprint algorithm.');
  const mismatches = [];
  const expectedFiles = Object.keys(manifest.files);
  const actualFiles = Object.keys(generated.files);
  for (const file of expectedFiles) {
    if (generated.files[file] !== manifest.files[file]) mismatches.push(file);
  }
  for (const file of actualFiles) {
    if (!Object.prototype.hasOwnProperty.call(manifest.files, file)) mismatches.push(file);
  }
  return {
    valid: mismatches.length === 0,
    mismatchCount: mismatches.length,
    mismatches,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const sourceDir = path.resolve(args[0] || path.join(__dirname, '..', 'deployment', 'bot-source'));
  const verifyMode = args.includes('--verify');
  const manifestArg = args.find((arg) => arg.startsWith('--manifest='));
  const manifestPath = manifestArg
    ? path.resolve(manifestArg.slice('--manifest='.length))
    : path.resolve(__dirname, '..', 'deployment', 'source.manifest.json');

  if (verifyMode) {
    const result = verify(sourceDir, manifestPath);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.valid ? 0 : 1);
  } else {
    const manifest = generateManifest(sourceDir);
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    console.log(JSON.stringify({
      algorithm: manifest.algorithm,
      fileCount: manifest.fileCount,
      manifestWritten: true,
    }, null, 2));
  }
}

module.exports = { generateManifest, verify };
