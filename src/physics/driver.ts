import { CONFIG, type Config } from '../config.ts';
import { clamp, mod, saturate } from '../core/math.ts';
import type { Track } from '../track/track.ts';
import type { Car } from './car.ts';
import { planFor } from '../track/racingLine.ts';
import { maxBraking, maxLateral } from './envelope.ts';
import { inverseSlipCurve } from './tire.ts';

/**
 * Drives a car round the racing line using the same inputs a player has. This is the
 * autopilot now, and the base every AI rival is built on.
 */
export class LineDriver {
  readonly track: Track;
  readonly cfg: Config;
  /** Share of the planned speed to aim for. */
  pace = 1;
  /** Sideways shift from the racing line, metres left. Used to pass and defend. */
  offset = 0;
  /** Speed limit set by traffic, m/s. */
  cap = Infinity;
  /** Extra room kept inside the road edge when shifted. */
  edgeMargin = 1.2;

  constructor(track: Track, cfg: Config = CONFIG) {
    this.track = track;
    this.cfg = cfg;
    this.pace = cfg.driver.pace;
  }

  /** Lateral position the driver wants at a track sample. */
  targetOffset(i: number): number {
    const room = this.track.halfWidth[i] - this.edgeMargin;
    return clamp(this.track.line.offset[i] + this.offset, -room, room);
  }

  /** Planned speed and acceleration at a track sample. */
  planAt(i: number, car: Car): { speed: number; accel: number } {
    const p = planFor(this.track.line, i, this.track.cl.ds, car.forwardSpeed);
    return { speed: p.speed * this.pace, accel: p.accel };
  }

  drive(car: Car): void {
    const { track, cfg } = this;
    const { cl } = track;
    const inputs = car.inputs;
    const v = Math.max(car.forwardSpeed, 0);
    const s = car.pose.s;

    // --- Steering: aim at a point ahead, turn the needed curvature into front tyre slip.
    const look = cfg.driver.lookBase + v * cfg.driver.lookTime;
    const i = track.indexAt(s + look);
    // Off the line, come back at a rate the tyres can spare instead of lunging for it.
    const away = car.pose.d - this.targetOffset(track.indexAt(s));
    const merge = (0.5 * cfg.driver.mergeGrip * maxLateral(cfg, v) * look * look) / Math.max(v * v, 16);
    const off = this.targetOffset(i) + away - clamp(away, -merge, merge);
    const tx = cl.x[i] + Math.cos(cl.heading[i]) * off - car.x;
    const tz = cl.z[i] - Math.sin(cl.heading[i]) * off - car.z;
    const travel = v > 4 ? Math.atan2(car.velX, car.velZ) : car.heading;
    const left = tx * Math.cos(travel) - tz * Math.sin(travel);
    const dist2 = tx * tx + tz * tz;
    const curvature = (2 * left) / dist2;
    const limit = maxLateral(cfg, v);
    const share = clamp((curvature * v * v) / limit, -1, 1);
    const slip =
      Math.sign(share) * inverseSlipCurve(Math.min(Math.abs(share), 0.985), cfg.tire.shape) * cfg.tire.peakSlipAngleFront;
    const L = cfg.chassis.cgToFront + cfg.chassis.cgToRear;
    const settle = (curvature * v - car.yawRate) * cfg.driver.yawDamping;
    inputs.steerAngle = v > 6 ? car.frontTravelAngle() + slip + settle : Math.atan(L * curvature);

    // --- Speed: follow the plan, with its own acceleration as feed-forward.
    const ahead = track.indexAt(s + v * 0.045);
    const p = this.planAt(ahead, car);
    const held = this.cap < p.speed;
    const target = held ? this.cap : p.speed;
    const plan = held ? Math.min(p.accel, 0) : p.accel;
    const error = target - v;
    // Well below a braking plan, after an incident say, there is still speed to pick up first.
    if ((plan < -1.5 && error < 4) || error < -1.2) {
      const ff = plan < 0 ? (-plan / maxBraking(cfg, v)) * 0.92 : 0;
      inputs.brake = saturate(ff * saturate(1 - error * 0.35) - error * cfg.driver.brakeGain);
      inputs.throttle = 0;
      if (inputs.brake < 0.04) inputs.brake = 0;
    } else {
      inputs.brake = 0;
      const ff = plan > 0 ? saturate(plan / 6) : 0.15;
      inputs.throttle = saturate(ff + error * cfg.driver.speedGain);
    }

    // Wide of the road: ease off until back on the asphalt.
    if (car.offTrack && v > 25) inputs.throttle = Math.min(inputs.throttle, 0.35);

    // --- Hybrid and DRS.
    const next = this.planAt(track.indexAt(s + 60), car).speed;
    inputs.ers = inputs.throttle > 0.95 && v > 45 && next > v - 2 && car.ersCharge > cfg.ers.capacity * 0.08;
    const zone = car.drsZone;
    if (zone >= 0 && car.drsEligible && !car.drsOpen && inputs.throttle > 0.9) {
      const left2 = mod(track.drsZones[zone].end - s, track.length);
      if (left2 > 80) inputs.toggleDrs = true;
    }
  }
}
