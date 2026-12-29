'use strict';

const { RingBuffer } = require('../utils/ringBuffer');

class LogService {
  constructor({ logger, bufferSize = 500 }) {
    this.logger = logger;
    this.botBuffer = new RingBuffer(bufferSize);
  }

  pushBotLog(level, message) {
    if (!message) return;
    this.botBuffer.push({
      timestamp: new Date().toISOString(),
      source: 'bot',
      level,
      message,
    });
  }

  getLogs({ source = 'manager', limit = 100, level = null } = {}) {
    const normalizedSource = String(source || 'manager').toLowerCase();
    if (normalizedSource === 'bot') {
      return this.botBuffer.getAll({ limit, level });
    }
    if (normalizedSource === 'all') {
      const managerLogs = this.logger
        .getRecent({ limit, level })
        .map((entry) => ({ ...entry, source: 'manager' }));
      const botLogs = this.botBuffer.getAll({ limit, level });
      return [...managerLogs, ...botLogs]
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
        .slice(-Math.max(1, Number(limit) || 100));
    }
    return this.logger
      .getRecent({ limit, level })
      .map((entry) => ({ ...entry, source: 'manager' }));
  }

  clearBotLogs() {
    this.botBuffer.clear();
  }
}

module.exports = { LogService };
