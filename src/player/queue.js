// Pure playback-queue logic. No DOM, no audio — unit-testable in Node.
//
// Repeat modes: 'off' | 'all' | 'one'
// Shuffle keeps a play-order permutation; the current track stays current
// when shuffle is toggled on.

export class Queue {
  constructor() {
    this.items = [];
    this.index = -1; // index into this.order
    this.order = []; // permutation of item indexes
    this.shuffle = false;
    this.repeat = 'off';
  }

  get current() {
    if (this.index < 0 || this.index >= this.order.length) return null;
    return this.items[this.order[this.index]] ?? null;
  }

  get length() {
    return this.items.length;
  }

  /** Replace queue with tracks, start at startAt (item index). */
  set(tracks, startAt = 0) {
    this.items = [...tracks];
    this.order = this.items.map((_, i) => i);
    if (this.shuffle) this.#shuffleOrder(startAt);
    this.index = this.items.length ? this.order.indexOf(startAt) : -1;
    return this.current;
  }

  /** Append a track to the end of the queue. */
  add(track) {
    this.items.push(track);
    this.order.push(this.items.length - 1);
    if (this.index === -1) this.index = 0;
    return track;
  }

  /** Insert a track to play right after the current one. */
  playNext(track) {
    this.items.push(track);
    const itemIndex = this.items.length - 1;
    if (this.index === -1) {
      this.order.push(itemIndex);
      this.index = 0;
    } else {
      this.order.splice(this.index + 1, 0, itemIndex);
    }
    return track;
  }

  /** Remove by position in play order. Returns removed track or null. */
  removeAt(orderPos) {
    if (orderPos < 0 || orderPos >= this.order.length) return null;
    const [itemIndex] = this.order.splice(orderPos, 1);
    const [removed] = this.items.splice(itemIndex, 1);
    this.order = this.order.map((i) => (i > itemIndex ? i - 1 : i));
    if (orderPos < this.index) this.index -= 1;
    if (this.index >= this.order.length) this.index = this.order.length - 1;
    return removed ?? null;
  }

  /** Move a queue entry (play-order positions). Current track stays current. */
  move(fromPos, toPos) {
    if (
      fromPos < 0 || toPos < 0 ||
      fromPos >= this.order.length || toPos >= this.order.length ||
      fromPos === toPos
    ) return false;
    const currentItem = this.order[this.index];
    const [moved] = this.order.splice(fromPos, 1);
    this.order.splice(toPos, 0, moved);
    this.index = this.order.indexOf(currentItem);
    return true;
  }

  /** Merge new facts into the current track without changing the order. */
  patchCurrent(patch) {
    if (!this.current) return null;
    const itemIndex = this.order[this.index];
    this.items[itemIndex] = { ...this.items[itemIndex], ...patch };
    return this.current;
  }

  /** Drop everything after the current track. */
  clearUpcoming() {
    const { current } = this;
    this.clear();
    if (current) this.set([current], 0);
  }

  clear() {
    this.items = [];
    this.order = [];
    this.index = -1;
  }

  setShuffle(on) {
    const currentItem = this.index >= 0 ? this.order[this.index] : null;
    this.shuffle = Boolean(on);
    if (this.shuffle) {
      this.#shuffleOrder(currentItem ?? 0);
    } else {
      this.order = this.items.map((_, i) => i);
    }
    this.index = currentItem === null ? (this.items.length ? 0 : -1) : this.order.indexOf(currentItem);
  }

  cycleRepeat() {
    this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off';
    return this.repeat;
  }

  /**
   * Advance. `auto=true` when a track ended by itself (repeat-one applies);
   * manual next ignores repeat-one, like every real player.
   * Returns the new current track, or null when playback should stop.
   */
  next({ auto = false } = {}) {
    if (!this.items.length) return null;
    if (auto && this.repeat === 'one') return this.current;
    if (this.index < this.order.length - 1) {
      this.index += 1;
      return this.current;
    }
    if (this.repeat === 'all') {
      this.index = 0;
      return this.current;
    }
    return null;
  }

  prev() {
    if (!this.items.length) return null;
    if (this.index > 0) {
      this.index -= 1;
      return this.current;
    }
    if (this.repeat === 'all') {
      this.index = this.order.length - 1;
      return this.current;
    }
    return this.current; // restart current
  }

  /** Upcoming tracks in play order (including current at [0] offset). */
  upcoming() {
    return this.order.map((itemIndex, pos) => ({
      track: this.items[itemIndex],
      pos,
      isCurrent: pos === this.index,
    }));
  }

  #shuffleOrder(keepFirstItem) {
    const rest = this.items.map((_, i) => i).filter((i) => i !== keepFirstItem);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    this.order = this.items.length ? [keepFirstItem, ...rest] : [];
  }
}
