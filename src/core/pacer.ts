/** Frames judged together. */
const WINDOW = 45;
/** Slower than this on average and the picture gets softer, milliseconds. */
const SLOW = 18.4;
const LEAST = 0.6;
const STEP = 0.1;

/**
 * Trades sharpness for smoothness. Watches frame times and suggests what share of the
 * preset's resolution to draw, so a slower machine holds 60 frames a second.
 */
export class Pacer {
  share = 1;
  private sum = 0;
  private count = 0;
  /** Average before the first drop, to see whether dropping helped. */
  private before = 0;
  private good = 0;
  /** Seconds of steady running needed before trying a sharper picture again. */
  private patience = 12;
  /** Set when fewer pixels do not help, because the graphics card is not what is slow. */
  private stuck = false;

  reset(): void {
    this.share = 1;
    this.sum = this.count = this.before = this.good = 0;
    this.patience = 12;
    this.stuck = false;
  }

  /** Feed one frame. True when `share` has changed. */
  frame(ms: number): boolean {
    // A long stall is a tab change or loading, not the pace of the game.
    if (ms > 200) return false;
    this.sum += ms;
    if (++this.count < WINDOW) return false;
    const mean = this.sum / this.count;
    this.sum = this.count = 0;
    if (this.stuck) return false;
    if (mean > SLOW) {
      this.good = 0;
      if (this.share > LEAST + 0.01) {
        this.before ||= mean;
        this.share = Math.max(LEAST, this.share - STEP);
        return true;
      }
      // Screens refresh in fixed beats, so only judge once every step has been tried.
      if (this.before > 0 && mean > this.before * 0.95) {
        this.stuck = true;
        this.share = 1;
        return true;
      }
      return false;
    }
    this.before = 0;
    this.good += (mean * WINDOW) / 1000;
    if (this.share < 1 && this.good > this.patience) {
      this.good = 0;
      // If this turns out too much, wait longer next time.
      this.patience *= 2;
      this.share = Math.min(1, this.share + STEP);
      return true;
    }
    return false;
  }
}
