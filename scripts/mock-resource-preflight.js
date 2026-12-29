'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const durationMs = Math.max(1000, Math.min(Number(process.argv[2]) || 30000, 300000));
const mockCount = Math.max(0, Math.min(Number(process.argv[3]) || 4, 4));
const samples = [];
const children = [];

function readMeminfo() {
  try {
    const text = fs.readFileSync('/proc/meminfo', 'utf8');
    const values = {};
    for (const key of ['MemTotal', 'MemAvailable', 'SwapTotal', 'SwapFree']) {
      const match = text.match(new RegExp(`^${key}:\\s+(\\d+)\\s+kB`, 'm'));
      values[key] = match ? Number(match[1]) * 1024 : null;
    }
    return values;
  } catch {
    return {};
  }
}

function readProcStat(pid) {
  try {
    const text = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = text.slice(text.lastIndexOf(')') + 2).trim().split(/\s+/);
    return {
      utimeTicks: Number(fields[11]),
      stimeTicks: Number(fields[12]),
      rssPages: Number(fields[21]),
    };
  } catch {
    return null;
  }
}

function readRssBytes(pid) {
  try {
    const text = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = text.match(/^VmRSS:\s+(\d+)\s+kB/m);
    return match ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

function readCpuTicks(pid) {
  try {
    const text = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = text.slice(text.lastIndexOf(')') + 2).trim().split(/\s+/);
    return Number(fields[11]) + Number(fields[12]);
  } catch {
    return null;
  }
}

function readLoadAverage() {
  try {
    const fields = fs.readFileSync('/proc/loadavg', 'utf8').trim().split(/\s+/);
    return {
      oneMinute: Number(fields[0]),
      fiveMinute: Number(fields[1]),
      fifteenMinute: Number(fields[2]),
    };
  } catch {
    return {};
  }
}

function storageUsage() {
  try {
    const stat = fs.statfsSync(os.tmpdir());
    return {
      totalBytes: stat.bsize * stat.blocks,
      freeBytes: stat.bsize * stat.bfree,
    };
  } catch {
    return {};
  }
}

for (let i = 0; i < mockCount; i++) {
  const child = spawn(process.execPath, [
    '-e',
    'setInterval(() => {}, 1000)',
  ], {
    stdio: 'ignore',
  });
  children.push({ name: `mock-bot-${i + 1}`, pid: child.pid, child });
}

const managerPid = process.pid;
const previousCpuTicks = new Map();
const interval = setInterval(() => {
  const elapsedAt = Date.now();
  const processEntries = [{
    name: 'manager-measurement-process',
    pid: managerPid,
    rssBytes: readRssBytes(managerPid),
  }, ...children.map(({ name, pid }) => ({
    name,
    pid,
    rssBytes: readRssBytes(pid),
  }))];
  const processes = processEntries.map((entry) => {
    const cpuTicks = readCpuTicks(entry.pid);
    const cpuTickDelta = cpuTicks === null
      ? null
      : cpuTicks - (previousCpuTicks.get(entry.pid) || cpuTicks);
    previousCpuTicks.set(entry.pid, cpuTicks);
    return { ...entry, cpuTicks, cpuTickDelta };
  });
  samples.push({
    elapsedMs: elapsedAt - startedAt,
    processes,
    memory: readMeminfo(),
    loadAverage: readLoadAverage(),
    storage: storageUsage(),
  });
}, 1000);

const startedAt = Date.now();
setTimeout(() => {
  clearInterval(interval);
  for (const entry of children) {
    if (!entry.child.killed) entry.child.kill('SIGTERM');
  }
  const summary = {
    mode: 'mock-process-only',
    durationMs,
    mockBotCount: mockCount,
    realWhatsAppSocketStarted: false,
    realPM2ProcessStarted: false,
    samples,
  };
  setTimeout(() => {
    console.log(JSON.stringify(summary, null, 2));
  }, 250);
}, durationMs);
