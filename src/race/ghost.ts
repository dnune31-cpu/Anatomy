import { lerp, wrapAngle } from '../core/math.ts';
import type { Car, CarPose } from '../physics/car.ts';

const RATE = 20;
const FIELDS = 8;

/** Records the player's lap as evenly spaced poses. */
export class GhostRecorder {
  private data: number[] = [];

  start(): void {
    this.data = [];
  }

  /** `t` is the time since the lap began. */
  step(car: Car, t: number): void {
    // Ten minutes is far longer than any lap worth keeping.
    if (this.data.length >= FIELDS * RATE * 600) return;
    while (this.data.length / FIELDS <= t * RATE) {
      this.data.push(car.x, car.y, car.z, car.heading, car.pitch, car.roll, car.steerAngle, car.wheels[0].spin);
    }
  }

  take(): Float32Array {
    return new Float32Array(this.data);
  }
}

/** Plays a recorded lap back. */
export class Ghost {
  private readonly data: Float32Array;
  private readonly frames: number;

  constructor(data: Float32Array) {
    this.data = data;
    this.frames = Math.floor(data.length / FIELDS);
  }

  get duration(): number {
    return (this.frames - 1) / RATE;
  }

  poseAt(t: number): CarPose | null {
    if (t < 0 || t > this.duration || this.frames < 2) return null;
    const u = t * RATE;
    const i = Math.min(Math.floor(u), this.frames - 2);
    const f = u - i;
    const a = i * FIELDS;
    const b = a + FIELDS;
    const d = this.data;
    const v = (k: number) => lerp(d[a + k], d[b + k], f);
    const turn = (k: number) => d[a + k] + wrapAngle(d[b + k] - d[a + k]) * f;
    const spin = v(7);
    return {
      x: v(0), y: v(1), z: v(2), heading: turn(3), pitch: v(4), roll: v(5), steer: v(6),
      spin: [spin, spin, spin, spin],
      travel: [0, 0, 0, 0],
    };
  }
}
