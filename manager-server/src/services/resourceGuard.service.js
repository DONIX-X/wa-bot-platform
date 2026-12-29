'use strict';

const { HttpError } = require('../utils/httpError');

class ResourceGuardService {
  constructor({ config, systemMetricsService, repos }) {
    this.config = config;
    this.systemMetricsService = systemMetricsService;
    this.repos = repos;
  }

  evaluate(overrideMetrics = null, requiredRamMb = null) {
    const metrics = overrideMetrics || this.systemMetricsService.getMetrics();
    const activeInstances = this.repos.countInstances({ status: 'running' });
    const availableRamMb = metrics.memory.freeMb;
    const storageFreeMb = metrics.disk ? metrics.disk.freeMb : null;
    const requiredRam = Math.max(
      this.config.minAvailableRamMb,
      requiredRamMb || this.config.estimatedBotRamMb
    );

    const reasons = [];
    if (activeInstances >= this.config.maxConcurrentInstances) {
      reasons.push(
        `Concurrent instance limit reached (${activeInstances}/${this.config.maxConcurrentInstances}).`
      );
    }
    if (availableRamMb < requiredRam) {
      reasons.push(
        `Available RAM (${availableRamMb} MB) is below safe threshold (${requiredRam} MB).`
      );
    }
    if (storageFreeMb !== null && storageFreeMb < this.config.minStorageFreeMb) {
      reasons.push(
        `Free storage (${storageFreeMb} MB) is below safe threshold (${this.config.minStorageFreeMb} MB).`
      );
    }

    return {
      canDeploy: reasons.length === 0,
      reasons,
      metrics,
      limits: {
        maxUsers: this.config.maxUsers,
        maxInstances: this.config.maxInstances,
        maxConcurrentInstances: this.config.maxConcurrentInstances,
        minAvailableRamMb: this.config.minAvailableRamMb,
        minStorageFreeMb: this.config.minStorageFreeMb,
        estimatedBotRamMb: this.config.estimatedBotRamMb,
      },
      activeInstances,
    };
  }

  assertCanDeploy(instance = null) {
    const instanceConfig = instance && instance.config;
    const requiredRamMb = instanceConfig && Number.isInteger(instanceConfig.maxMemoryMb)
      ? instanceConfig.maxMemoryMb
      : null;
    const report = this.evaluate(null, requiredRamMb);
    if (!report.canDeploy) {
      throw new HttpError(
        507,
        `Insufficient resources to deploy another bot instance: ${report.reasons.join(' ')}`,
        'INSUFFICIENT_RESOURCES',
        {
          reasons: report.reasons,
          availableRamMb: report.metrics.memory.freeMb,
          storageFreeMb: report.metrics.disk ? report.metrics.disk.freeMb : null,
          activeInstances: report.activeInstances,
          limits: report.limits,
        }
      );
    }
    return report;
  }

  captureSnapshot() {
    const metrics = this.systemMetricsService.getMetrics();
    const activeInstances = this.repos.countInstances({ status: 'running' });
    const cpuPercent =
      metrics.cpuCount > 0
        ? Math.min(100, Math.round((metrics.loadAverage[0] / metrics.cpuCount) * 1000) / 10)
        : 0;

    this.repos.recordResourceSnapshot({
      totalRamMb: metrics.memory.totalMb,
      availableRamMb: metrics.memory.freeMb,
      usedRamPercent: metrics.memory.usedPercent,
      cpuPercent,
      storageFreeMb: metrics.disk ? metrics.disk.freeMb : null,
      activeInstances,
    });
    return metrics;
  }
}

module.exports = { ResourceGuardService };
