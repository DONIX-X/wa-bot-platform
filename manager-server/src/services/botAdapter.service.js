'use strict';

const crypto = require('node:crypto');
const { HttpError } = require('../utils/httpError');
const { parsePhoneNumber, maskPhoneNumber } = require('../utils/validators');

function generateMockPairingCode() {
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

/**
 * Safe mock integration adapter for the external DONIX MD bot.
 * - Does NOT create a second WhatsApp socket.
 * - Does NOT load or initialize the bot's pairing module.
 * - Does NOT read, copy, or modify WhatsApp authentication/session files.
 */
class MockBotAdapter {
  constructor({ config, pm2Adapter, repos, logger, eventBus }) {
    this.mode = 'mock';
    this.config = config;
    this.pm2Adapter = pm2Adapter;
    this.repos = repos;
    this.logger = logger;
    this.eventBus = eventBus;
    this.activePairing = null;
  }

  async getStatus() {
    const processStatus = await this.pm2Adapter.getStatus();
    return {
      integrationMode: this.config.botIntegrationMode,
      adapter: this.mode,
      liveControlEnabled: this.config.enableLiveBotControl,
      connected: false,
      socketOwner: 'external_donixbot_process',
      pairingActive: Boolean(this._getActivePairing()),
      process: processStatus,
      sessionAccessPolicy: 'READ_ONLY_UNTOUCHED',
    };
  }

  _getActivePairing() {
    if (this.activePairing && Date.now() >= Date.parse(this.activePairing.expiresAt)) {
      this.activePairing = null;
    }
    return this.activePairing;
  }

  getPairingStatus() {
    const current = this._getActivePairing();
    return {
      adapter: this.mode,
      livePairingSupported: false,
      active: Boolean(current),
      session: current ? { ...current } : null,
      note:
        this.config.botIntegrationMode === 'mock'
          ? 'Mock adapter active: pairing is simulated and never touches WhatsApp sessions.'
          : 'Live pairing bridge requires an explicit IPC endpoint inside DONIX MD (not implemented).',
    };
  }

  requestPairing(rawPhoneNumber, actor = 'admin') {
    const cleaned = parsePhoneNumber(rawPhoneNumber);

    if (this.config.botIntegrationMode !== 'mock') {
      throw new HttpError(
        501,
        'Live WhatsApp pairing requires explicit bot-side IPC integration; refusing to access session files.',
        'PAIRING_BRIDGE_NOT_CONFIGURED'
      );
    }

    const now = Date.now();
    const expiresAt = new Date(now + 120 * 1000).toISOString();
    this.activePairing = {
      id: crypto.randomBytes(6).toString('hex'),
      maskedPhone: maskPhoneNumber(cleaned),
      code: generateMockPairingCode(),
      status: 'pending_confirmation',
      simulated: true,
      createdAt: new Date(now).toISOString(),
      expiresAt,
    };

    // Never log or persist the raw phone number or pairing code in SQLite/audit logs.
    this.repos.recordAudit('bot.pair_requested', actor, {
      sessionId: this.activePairing.id,
      maskedPhone: this.activePairing.maskedPhone,
      simulated: true,
    });
    this.logger.info('Mock bot pairing requested', {
      sessionId: this.activePairing.id,
      maskedPhone: this.activePairing.maskedPhone,
    });
    this.eventBus.emit('pairing_status', this.getPairingStatus());

    return { ...this.activePairing };
  }
}

module.exports = { MockBotAdapter };
