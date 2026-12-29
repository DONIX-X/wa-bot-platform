'use strict';

class EventBusService {
  constructor({ maxClients = 5, heartbeatMs = 25000 } = {}) {
    this.maxClients = maxClients;
    this.heartbeatMs = heartbeatMs;
    this.clients = new Set(); // Set<{ res, uid, role }>
    this.heartbeatTimer = null;
  }

  _ensureHeartbeat() {
    if (this.heartbeatTimer || this.clients.size === 0) return;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        try {
          client.res.write(': heartbeat\n\n');
        } catch {
          this.clients.delete(client);
        }
      }
      if (this.clients.size === 0) {
        this._stopHeartbeat();
      }
    }, this.heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  _stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  canAccept() {
    return this.clients.size < this.maxClients;
  }

  attach(req, res, { uid = null, role = 'user' } = {}, initialEvent = null) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client = { res, uid, role };
    this.clients.add(client);
    this._ensureHeartbeat();

    if (initialEvent) {
      this._send(res, initialEvent.type, initialEvent.data);
    }

    req.on('close', () => {
      this.clients.delete(client);
      if (this.clients.size === 0) {
        this._stopHeartbeat();
      }
    });
  }

  _send(res, event, data) {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  emit(event, data, { ownerId = null } = {}) {
    if (this.clients.size === 0) return;
    const payload = { ...data, timestamp: new Date().toISOString() };
    for (const client of this.clients) {
      // Enforce strict per-user isolation over SSE: only admin or owning user receives instance events.
      if (ownerId !== null && client.role !== 'admin' && client.uid !== ownerId) {
        continue;
      }
      try {
        this._send(client.res, event, payload);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  get clientCount() {
    return this.clients.size;
  }

  closeAll() {
    this._stopHeartbeat();
    for (const client of this.clients) {
      try {
        client.res.end();
      } catch {
        // Ignore already-closed responses
      }
    }
    this.clients.clear();
  }
}

module.exports = { EventBusService };
