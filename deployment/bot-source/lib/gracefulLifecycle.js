'use strict';

class GracefulLifecycle {
    constructor() {
        this.timers = new Set();
        this.sockets = new Set();
        this.flushers = new Set();
        this.shuttingDown = false;
    }

    trackTimer(timer) {
        if (timer) this.timers.add(timer);
        return timer;
    }

    trackSocket(socket) {
        if (socket) this.sockets.add(socket);
        return socket;
    }

    trackFlusher(flusher) {
        if (typeof flusher === 'function') this.flushers.add(flusher);
    }

    async shutdown(signal = 'SHUTDOWN') {
        if (this.shuttingDown) return;
        this.shuttingDown = true;

        for (const timer of this.timers) {
            clearInterval(timer);
            clearTimeout(timer);
        }
        this.timers.clear();

        for (const flusher of this.flushers) {
            try {
                await flusher();
            } catch {}
        }

        for (const socket of this.sockets) {
            try {
                await socket.ws?.close();
            } catch {}
        }
        this.sockets.clear();
    }
}

const lifecycle = new GracefulLifecycle();
module.exports = { GracefulLifecycle, lifecycle };
