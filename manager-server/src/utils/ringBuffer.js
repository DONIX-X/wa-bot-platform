'use strict';

class RingBuffer {
  constructor(capacity = 500) {
    const size = Number.isInteger(capacity) && capacity > 0 ? capacity : 500;
    this.capacity = size;
    this.items = [];
  }

  push(entry) {
    if (this.items.length >= this.capacity) {
      this.items.shift();
    }
    this.items.push(entry);
  }

  getAll({ limit = this.capacity, level = null } = {}) {
    const maxItems = Math.max(1, Math.min(Number(limit) || this.capacity, this.capacity));
    const filtered = level ? this.items.filter((item) => item.level === level) : this.items;
    return filtered.slice(-maxItems);
  }

  clear() {
    this.items.length = 0;
  }

  get size() {
    return this.items.length;
  }
}

module.exports = { RingBuffer };
