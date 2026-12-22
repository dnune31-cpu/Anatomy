import type { Car } from '../physics/car.ts';
import type { Track } from '../track/track.ts';

/** Spacing of the stored time marks along the lap, metres. */
export const MARK = 10;

export interface LapResult {
  lap: number;
  time: number;
  valid: boolean;
  sectors: [number, number, number];
  /** Lap time on passing each mark, seconds. */
  marks: Float32Array;
}

/** Counts laps for one car and times them to a fraction of a physics step. */
export class LapTimer {
  readonly track: Track;
  /** 0 until the line is first crossed. */
  lap = 0;
  current = 0;
  last: LapResult | null = null;
  best: LapResult | null = null;
  /** False once this lap has broken the track limits or been interrupted by a reset. */
  valid = true;
  /** Sector being driven, 0 to 2, and the finished ones. */
  sector = 0;
  splits: number[] = [];
  onLap: ((r: LapResult) => void) | null = null;
  onInvalid: ((reason: 'limits' | 'reset') => void) | null = null;

  private readonly marks: Float32Array;
  private prevS = -1;
  private armed = false;
  private started = 0;

  constructor(track: Track) {
    this.track = track;
    this.marks = new Float32Array(Math.ceil(track.length / MARK) + 1);
  }

  /** Simulation time at which the current lap began. */
  get startTime(): number {
    return this.started;
  }

  reset(): void {
    this.lap = 0;
    this.current = 0;
    this.last = null;
    this.valid = true;
    this.prevS = -1;
    this.armed = false;
    this.sector = 0;
    this.splits = [];
  }

  /** Call after the car is moved by hand, so the jump is not read as driving. */
  relocate(): void {
    this.prevS = -1;
    if (this.lap > 0) this.invalidate('reset');
  }

  invalidate(reason: 'limits' | 'reset'): void {
    if (!this.valid) return;
    this.valid = false;
    if (this.lap > 0) this.onInvalid?.(reason);
  }

  step(car: Car, dt: number): void {
    const { length, sectors } = this.track;
    const s = car.pose.s;
    const v = Math.max(car.speed, 1);
    if (this.prevS >= 0) {
      const crossed = this.prevS > length * 0.8 && s < length * 0.2;
      const reversed = this.prevS < length * 0.2 && s > length * 0.8;
      if (crossed && (this.lap === 0 || this.armed)) this.finish(car.time - Math.min(s / v, dt), car);
      if (reversed) this.armed = false;
    }
    // Half distance must be passed before the line counts again.
    if (s > length * 0.45 && s < length * 0.6) this.armed = true;
    if (this.lap > 0) {
      this.current = car.time - this.started;
      const gate = sectors[this.sector];
      if (this.sector < 2 && this.splits.length === this.sector && s >= gate && s < gate + 60) {
        const at = this.current - Math.min((s - gate) / v, dt);
        this.splits.push(at - this.splits.reduce((a, b) => a + b, 0));
        this.sector++;
      }
      const m = Math.floor(s / MARK);
      if (this.prevS >= 0 && Math.floor(this.prevS / MARK) !== m && m < this.marks.length) {
        this.marks[m] = this.current - Math.min((s - m * MARK) / v, dt);
      }
      if (car.beyondLimits) this.invalidate('limits');
    }
    this.prevS = s;
  }

  /** Seconds behind (positive) or ahead of a stored lap at the car's position. */
  deltaTo(ref: Float32Array | null, car: Car): number | null {
    if (!ref || this.lap === 0 || this.current < 1) return null;
    const u = car.pose.s / MARK;
    const i = Math.floor(u);
    const a = ref[i];
    const b = ref[Math.min(i + 1, ref.length - 1)];
    if (!a && i > 1) return null;
    return this.current - (b > a ? a + (b - a) * (u - i) : a);
  }

  private finish(at: number, car: Car): void {
    if (this.lap > 0) {
      const time = at - this.started;
      // A lap that skipped a sector gate, for example after a reset, is not a real lap.
      const whole = this.splits.length === 2;
      const [a = 0, b = 0] = this.splits;
      const r: LapResult = {
        lap: this.lap, time, valid: this.valid && whole, sectors: [a, b, time - a - b], marks: this.marks.slice(),
      };
      r.marks[r.marks.length - 1] = time;
      this.last = r;
      if (r.valid && (!this.best || time < this.best.time)) this.best = r;
      this.lap++;
      this.begin(at, car);
      this.onLap?.(r);
    } else {
      this.lap = 1;
      this.begin(at, car);
    }
  }

  private begin(at: number, car: Car): void {
    this.started = at;
    this.current = car.time - at;
    this.valid = true;
    this.armed = false;
    this.sector = 0;
    this.splits = [];
    this.marks.fill(0);
  }
}

export function formatTime(t: number | null): string {
  if (t === null) return '-:--.---';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
