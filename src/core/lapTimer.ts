import type { Car } from '../physics/car.ts';

/** Counts laps and times them to the sub-step. Extended with sectors and deltas in stage (c). */
export class LapTimer {
  lap = 0;
  current = 0;
  last: number | null = null;
  best: number | null = null;
  valid = true;
  private prevS = -1;
  private armed = false;
  private startTime = 0;

  reset(): void {
    this.lap = 0;
    this.current = 0;
    this.valid = true;
    this.prevS = -1;
    this.armed = false;
  }

  /** Call after a teleport, so the jump is not read as a lap. */
  relocate(): void {
    this.prevS = -1;
    this.valid = false;
  }

  step(car: Car, dt: number): void {
    const L = car.track.length;
    const s = car.pose.s;
    if (this.prevS >= 0) {
      const crossed = this.prevS > L * 0.8 && s < L * 0.2;
      const reversed = this.prevS < L * 0.2 && s > L * 0.8;
      if (crossed && (this.lap === 0 || this.armed)) {
        const after = s / Math.max(car.speed, 1);
        const at = car.time - Math.min(after, dt);
        if (this.lap > 0) {
          this.last = at - this.startTime;
          if (this.valid && (this.best === null || this.last < this.best)) this.best = this.last;
        }
        this.lap++;
        this.startTime = at;
        this.valid = true;
        this.armed = false;
      }
      if (reversed) this.armed = false;
    }
    // Half distance must be passed before the line counts again.
    if (s > L * 0.45 && s < L * 0.6) this.armed = true;
    if (car.offTrack) this.valid = false;
    this.current = this.lap > 0 ? car.time - this.startTime : 0;
    this.prevS = s;
  }
}

export function formatTime(t: number | null): string {
  if (t === null) return '-:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
