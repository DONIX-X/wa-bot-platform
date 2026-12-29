'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { RingBuffer } = require('../utils/ringBuffer');
const { redact } = require('../utils/redact');

const LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const MAX_LOG_FILE_BYTES = 2 * 1024 * 1024; // 2 MB rotation cap for Honor 7X storage

class Logger {
  constructor({ level = 'info', bufferSize = 300, logDir = null, consoleOutput = true } = {}) {
    this.level = Object.prototype.hasOwnProperty.call(LEVELS, level) ? level : 'info';
    this.buffer = new RingBuffer(bufferSize);
    this.logDir = logDir;
    this.consoleOutput = consoleOutput;
    this.logFilePath = logDir ? path.join(logDir, 'manager.log') : null;

    if (this.logDir) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  _write(level, message, meta = undefined) {
    const safeMeta = meta !== undefined ? redact(meta) : undefined;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      source: 'manager',
      message: String(message),
      ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
    };

    this.buffer.push(entry);

    if (LEVELS[level] > LEVELS[this.level]) {
      return entry;
    }

    const serialized = JSON.stringify(entry);

    if (this.consoleOutput) {
      if (level === 'error' || level === 'warn') {
        console.error(serialized);
      } else {
        console.log(serialized);
      }
    }

    if (this.logFilePath) {
      try {
        if (fs.existsSync(this.logFilePath)) {
          const stat = fs.statSync(this.logFilePath);
          if (stat.size >= MAX_LOG_FILE_BYTES) {
            const rotatedPath = `${this.logFilePath}.1`;
            fs.renameSync(this.logFilePath, rotatedPath);
          }
        }
        fs.appendFileSync(this.logFilePath, `${serialized}\n`, 'utf8');
      } catch {
        // Avoid crashing manager server on transient disk errors.
      }
    }

    return entry;
  }

  error(message, meta) {
    return this._write('error', message, meta);
  }

  warn(message, meta) {
    return this._write('warn', message, meta);
  }

  info(message, meta) {
    return this._write('info', message, meta);
  }

  debug(message, meta) {
    return this._write('debug', message, meta);
  }

  getRecent(options = {}) {
    return this.buffer.getAll(options);
  }
}

module.exports = { Logger };
