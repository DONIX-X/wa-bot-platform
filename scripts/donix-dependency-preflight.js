'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const sourceDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'deployment', 'bot-source'));
const dependencyDirArg = process.argv[3] || process.env.WA_BOT_DEPENDENCY_DIR || '';
const dependencyDir = dependencyDirArg ? path.resolve(dependencyDirArg) : null;
const results = {
  sourceDir,
  dependencyDir: dependencyDir || null,
  platform: process.platform,
  arch: process.arch,
  node: process.version,
  packages: {},
};

function testPackage(name) {
  try {
    const searchPaths = dependencyDir
      ? [dependencyDir, path.join(dependencyDir, 'node_modules'), sourceDir]
      : [sourceDir];
    const resolved = require.resolve(name, { paths: searchPaths });
    require(resolved);
    results.packages[name] = { status: 'ok', resolved: true };
  } catch (error) {
    results.packages[name] = {
      status: 'failed',
      resolved: dependencyDir
        ? fs.existsSync(path.join(dependencyDir, 'node_modules', name))
        : fs.existsSync(path.join(sourceDir, 'node_modules', name)),
      errorCode: error && error.code ? String(error.code) : 'UNKNOWN',
    };
  }
}

testPackage('@whiskeysockets/baileys');
testPackage('ws');
testPackage('libsignal');
testPackage('jimp');
testPackage('sharp');

const ffmpeg = spawnSync('ffmpeg', ['-hide_banner', '-version'], {
  encoding: 'utf8',
  timeout: 5000,
});
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-ffmpeg-'));
const sample = path.join(tempDir, 'tone.wav');
let mediaStatus = 'not_tested';
let mediaErrorCode = null;
if (ffmpeg.status === 0) {
  const media = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-y', sample],
    { encoding: 'utf8', timeout: 10000 }
  );
  mediaStatus = media.status === 0 && fs.existsSync(sample) ? 'ok' : 'failed';
  mediaErrorCode = media.status === 0 ? null : String(media.error?.code || 'FFMPEG_NONZERO');
}
if (fs.existsSync(sample)) fs.rmSync(sample, { force: true });
fs.rmdirSync(tempDir);

results.ffmpeg = {
  status: ffmpeg.status === 0 ? 'ok' : 'failed',
  mediaStatus,
  errorCode: ffmpeg.status === 0 ? mediaErrorCode : String(ffmpeg.error?.code || 'FFMPEG_NONZERO'),
};
results.networkSocketNotStarted = true;
results.realWhatsappSocketNotStarted = true;
results.moduleResolution = 'CommonJS: NODE_PATH plus explicit paths; ESM: optional external loader';

console.log(JSON.stringify(results, null, 2));
