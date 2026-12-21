import type { Config } from '../config.ts';
import { clamp } from '../core/math.ts';

/**
 * Closed-form estimate of what the car can do at a given speed. The racing line planner,
 * AI and steering limit all read this, so they follow whatever the tyres and aero are set to.
 */
export function mu(cfg: Config, base: number, load: number): number {
  const t = cfg.tire;
  const f = 1 - t.loadSensitivity * Math.log2(Math.max(load, 1) / t.referenceLoad);
  return base * clamp(f, t.minMuFactor, 1.25);
}

export function downforce(cfg: Config, v: number): number {
  return 0.5 * cfg.aero.airDensity * cfg.aero.downforceArea * v * v;
}

export function drag(cfg: Config, v: number): number {
  return 0.5 * cfg.aero.airDensity * cfg.aero.dragArea * v * v;
}

export function maxLateral(cfg: Config, v: number): number {
  const m = cfg.chassis.mass;
  const total = m * cfg.sim.gravity + downforce(cfg, v);
  const base = (cfg.tire.muFront + cfg.tire.muRear) / 2;
  // Outer wheels carry most of the load in a corner, so use a loaded-wheel estimate.
  return (mu(cfg, base, total * 0.36) * total) / m;
}

export function maxBraking(cfg: Config, v: number): number {
  const m = cfg.chassis.mass;
  const total = m * cfg.sim.gravity + downforce(cfg, v);
  const base = ((cfg.tire.muFront + cfg.tire.muRear) / 2) * cfg.tire.longitudinalFactor;
  return (mu(cfg, base, total * 0.3) * total + drag(cfg, v)) / m;
}

export function maxDrive(cfg: Config, v: number, extraPower = 0): number {
  const m = cfg.chassis.mass;
  const c = cfg.chassis;
  const share = c.cgToFront / (c.cgToFront + c.cgToRear);
  const rear = m * cfg.sim.gravity * share + downforce(cfg, v) * (1 - cfg.aero.frontBalance);
  const transfer = (m * 9 * c.cgHeight) / (c.cgToFront + c.cgToRear);
  const load = rear + transfer;
  const grip = mu(cfg, cfg.tire.muRear * cfg.tire.longitudinalFactor, load / 2) * load;
  const power = (cfg.engine.power + extraPower) / Math.max(v, 8);
  return (Math.min(grip, power) - drag(cfg, v)) / m;
}

/** Largest speed at which a corner of this curvature can be held. */
export function cornerSpeed(cfg: Config, curvature: number, use: number, vMax = 98): number {
  const k = Math.abs(curvature);
  if (k * vMax * vMax < maxLateral(cfg, vMax) * use) return vMax;
  let lo = 4;
  let hi = vMax;
  for (let i = 0; i < 24; i++) {
    const v = (lo + hi) / 2;
    if (k * v * v < maxLateral(cfg, v) * use) lo = v;
    else hi = v;
  }
  return lo;
}
