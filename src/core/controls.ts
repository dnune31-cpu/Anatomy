import type { Config } from '../config.ts';
import { approach, lerp, saturate } from './math.ts';

/** Raw held state of the driving keys. */
export interface KeyState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
}

/**
 * Turns on/off keys into smooth pedals and steering. Steering builds more slowly as speed
 * rises and always centres faster than it builds, so quick taps make small corrections.
 */
export class KeyboardSmoother {
  /** Linear steering position before the response curve. */
  private raw = 0;
  steer = 0;
  throttle = 0;
  brake = 0;

  reset(): void {
    this.raw = this.steer = this.throttle = this.brake = 0;
  }

  update(dt: number, k: KeyState, speed: number, cfg: Config, assisted = true): void {
    const s = cfg.steering;
    const t = saturate((speed * 3.6) / 300);
    const target = (k.left ? 1 : 0) - (k.right ? 1 : 0);
    const calm = assisted ? 1 : s.keyUnassisted;
    const rise = dt / calm / lerp(s.keyRiseSlow, s.keyRiseFast, t);
    const back = dt / calm / lerp(s.keyReturnSlow, s.keyReturnFast, t);
    if (target === 0 || target * this.raw < 0) {
      this.raw = approach(this.raw, 0, target === 0 ? back : back * (assisted ? s.keyReverse : 1));
      if (this.raw === 0 && target !== 0) this.raw = target * rise * 0.5;
    } else {
      this.raw = approach(this.raw, target, rise);
    }
    this.steer = this.raw * (1 - s.keyExpo + s.keyExpo * this.raw * this.raw);

    const p = cfg.pedals;
    this.throttle = approach(this.throttle, k.up ? 1 : 0, dt / (k.up ? p.throttleRise : p.throttleFall));
    this.brake = approach(this.brake, k.down ? 1 : 0, dt / (k.down ? p.brakeRise : p.brakeFall));
  }
}
