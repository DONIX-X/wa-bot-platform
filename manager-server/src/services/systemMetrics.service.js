'use strict';

const fs = require('node:fs');
const os = require('node:os');

function bytesToMb(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

class SystemMetricsService {
  constructor({ dataDir }) {
    this.dataDir = dataDir;
  }

  _getDiskInfo() {
    try {
      if (typeof fs.statfsSync === 'function' && this.dataDir) {
        const stat = fs.statfsSync(this.dataDir);
        const totalBytes = stat.bsize * stat.blocks;
        const freeBytes = stat.bsize * stat.bavail;
        return {
          totalMb: bytesToMb(totalBytes),
          freeMb: bytesToMb(freeBytes),
          usedPercent:
            totalBytes > 0 ? Math.round(((totalBytes - freeBytes) / totalBytes) * 1000) / 10 : 0,
        };
      }
    } catch {
      // Optional on platforms without statfsSync support
    }
    return null;
  }

  getMetrics() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const processMem = process.memoryUsage();

    return {
      platform: os.platform(),
      arch: os.arch(),
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      hostUptimeSeconds: Math.floor(os.uptime()),
      cpuCount: os.cpus().length,
      loadAverage: os.loadavg(),
      memory: {
        totalMb: bytesToMb(totalMem),
        usedMb: bytesToMb(usedMem),
        freeMb: bytesToMb(freeMem),
        usedPercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0,
      },
      process: {
        pid: process.pid,
        rssMb: bytesToMb(processMem.rss),
        heapUsedMb: bytesToMb(processMem.heapUsed),
        heapTotalMb: bytesToMb(processMem.heapTotal),
        budgetMb: 220,
      },
      disk: this._getDiskInfo(),
    };
  }
}

module.exports = { SystemMetricsService };
