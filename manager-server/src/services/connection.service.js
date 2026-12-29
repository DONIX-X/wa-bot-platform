'use strict';

const os = require('node:os');

function isTailscaleIp(ip) {
  if (!ip) return false;
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  // Tailscale uses CGNAT range 100.64.0.0/10
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

class ConnectionService {
  constructor({ config, repos, eventBus }) {
    this.config = config;
    this.repos = repos;
    this.eventBus = eventBus;
  }

  getStatus() {
    const interfaces = os.networkInterfaces();
    const localLanIps = [];
    const tailscaleIps = [];

    for (const [name, addrs] of Object.entries(interfaces)) {
      for (const addr of addrs || []) {
        if (addr.family !== 'IPv4' || addr.internal) continue;
        if (isTailscaleIp(addr.address) || name.toLowerCase().includes('tailscale')) {
          tailscaleIps.push({ interface: name, address: addr.address });
        } else {
          localLanIps.push({ interface: name, address: addr.address });
        }
      }
    }

    const bindScope =
      this.config.host === '127.0.0.1' || this.config.host === 'localhost'
        ? 'loopback_only'
        : this.config.host === '0.0.0.0'
          ? 'all_interfaces'
          : isTailscaleIp(this.config.host)
            ? 'tailscale_interface'
            : 'specific_interface';

    return {
      host: this.config.host,
      port: this.config.port,
      bindScope,
      localWifi: {
        supported: true,
        reachableHint: bindScope !== 'loopback_only',
        candidateAddresses: localLanIps,
      },
      remoteAccess: {
        provider: 'tailscale',
        configuredHint: Boolean(this.config.tailscaleHint) || tailscaleIps.length > 0,
        detectedInterfaces: tailscaleIps,
        publicInternetExposed: false,
        remoteVerified: false,
        note: 'Remote connectivity via Tailscale is not verified until tested on the Honor 7X.',
      },
      activeSseClients: this.eventBus.clientCount,
      recentConnections: this.repos.getRecentConnections(5),
    };
  }
}

module.exports = { ConnectionService, isTailscaleIp };
