// Caps consecutive auto-skip failures so a broken provider cannot loop
// through the whole queue spamming toasts. Pure logic, unit-tested.
export const MAX_CONSECUTIVE_FAILURES = 3;

export class PlaybackGuard {
  constructor(max = MAX_CONSECUTIVE_FAILURES) {
    this.max = max;
    this.failures = 0;
  }
  /** Record a playback failure. Returns true if auto-skip is allowed. */
  recordFailure() {
    this.failures += 1;
    return this.failures < this.max;
  }
  get exhausted() {
    return this.failures >= this.max;
  }
  reset() {
    this.failures = 0;
  }
}

/** Only a real autoplay-policy rejection is "blocked"; other play()
 *  rejections are stream errors handled by the audio error path. */
export function isAutoplayBlock(err) {
  return err?.name === 'NotAllowedError';
}
