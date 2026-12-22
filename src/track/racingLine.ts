import type { Config } from '../config.ts';
import { clamp, mod, smoothClosed } from '../core/math.ts';
import { cornerSpeed, maxBraking, maxDrive } from '../physics/envelope.ts';
import { differentiate, type Centreline } from './spline.ts';

export interface RacingLine {
  /** Lateral offset from the centreline at each track sample, positive left. */
  offset: Float64Array;
  x: Float64Array;
  z: Float64Array;
  heading: Float64Array;
  curvature: Float64Array;
  /** Planned speed, m/s. */
  speed: Float64Array;
  /** Planned longitudinal acceleration, m/s^2. */
  accel: Float64Array;
  /** Fastest speed from which the corners ahead can still be made, however it was reached, m/s. */
  ceiling: Float64Array;
}

/**
 * Minimum-curvature line: slide each point sideways inside the road so the sum of squared
 * second differences is smallest. Solved coarse to fine so long corners converge.
 */
export function solveOffsets(cl: Centreline, halfWidth: Float64Array, margin: number): Float64Array {
  let offsets = new Float64Array(cl.n);
  for (const stride of [16, 8, 4, 2]) {
    const m = Math.round(cl.n / stride);
    const px = new Float64Array(m);
    const pz = new Float64Array(m);
    const nx = new Float64Array(m);
    const nz = new Float64Array(m);
    const lim = new Float64Array(m);
    const e = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const j = Math.round((i * cl.n) / m) % cl.n;
      px[i] = cl.x[j];
      pz[i] = cl.z[j];
      nx[i] = Math.cos(cl.heading[j]);
      nz[i] = -Math.sin(cl.heading[j]);
      lim[i] = Math.max(0, halfWidth[j] - margin);
      e[i] = clamp(offsets[j], -lim[i], lim[i]);
    }
    const iterations = stride === 16 ? 4000 : stride === 8 ? 1500 : stride === 4 ? 500 : 150;
    const X = (i: number) => px[i] + nx[i] * e[i];
    const Z = (i: number) => pz[i] + nz[i] * e[i];
    for (let it = 0; it < iterations; it++) {
      for (let i = 0; i < m; i++) {
        const a = mod(i - 2, m);
        const b = mod(i - 1, m);
        const c = mod(i + 1, m);
        const d = mod(i + 2, m);
        const gx = X(a) - 4 * X(b) + 6 * X(i) - 4 * X(c) + X(d);
        const gz = Z(a) - 4 * Z(b) + 6 * Z(i) - 4 * Z(c) + Z(d);
        const g = gx * nx[i] + gz * nz[i];
        e[i] = clamp(e[i] - (1.55 * g) / 6, -lim[i], lim[i]);
      }
    }
    const next = new Float64Array(cl.n);
    for (let j = 0; j < cl.n; j++) {
      const u = (j * m) / cl.n;
      const i = Math.floor(u);
      const f = u - i;
      next[j] = e[i % m] * (1 - f) + e[(i + 1) % m] * f;
    }
    offsets = next;
  }
  return smoothClosed(offsets, 3);
}

export function buildRacingLine(
  cl: Centreline,
  halfWidth: Float64Array,
  grade: Float64Array,
  cfg: Config,
): RacingLine {
  return buildLine(cl, solveOffsets(cl, halfWidth, cfg.racingLine.margin), grade, cfg);
}

/** Any path along the road, given its offset from the centreline, with a speed plan. */
export function buildLine(cl: Centreline, offset: Float64Array, grade: Float64Array, cfg: Config): RacingLine {
  const n = cl.n;
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = cl.x[i] + Math.cos(cl.heading[i]) * offset[i];
    z[i] = cl.z[i] - Math.sin(cl.heading[i]) * offset[i];
  }
  const { heading } = differentiate(x, z, cl.ds);
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = mod(i - 2, n);
    const b = mod(i + 2, n);
    let dh = heading[b] - heading[a];
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    const len = Math.hypot(x[b] - x[mod(i, n)], z[b] - z[i]) + Math.hypot(x[i] - x[a], z[i] - z[a]);
    curvature[i] = dh / len;
  }
  const line: RacingLine = {
    offset,
    x,
    z,
    heading,
    curvature: smoothClosed(curvature, 2),
    speed: new Float64Array(n),
    accel: new Float64Array(n),
    ceiling: new Float64Array(n),
  };
  planSpeed(line, cl.ds, grade, cfg);
  return line;
}

/**
 * Plan at a sample for a car doing `v`. A tow, DRS or the battery can carry a car past the
 * planned top speed; from there only the next braking point matters.
 */
export function planFor(line: RacingLine, i: number, ds: number, v: number): { speed: number; accel: number } {
  if (v < 55 || v < line.speed[i] - 1) return { speed: line.speed[i], accel: line.accel[i] };
  const a = line.ceiling[i];
  const b = line.ceiling[(i + 1) % line.ceiling.length];
  return { speed: a, accel: (b * b - a * a) / (2 * ds) };
}

/** Corner limits first, then a backward pass for braking and a forward pass for traction. */
export function planSpeed(line: RacingLine, ds: number, grade: Float64Array, cfg: Config): void {
  const n = line.speed.length;
  const r = cfg.racingLine;
  const v = line.speed;
  const corner = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    corner[i] = cornerSpeed(cfg, line.curvature[i], r.lateralUse);
    v[i] = corner[i];
  }
  // Grip left for speeding up or slowing down after cornering has taken its share.
  const spare = (i: number, speed: number) => {
    const used = clamp((speed / corner[i]) ** 2, 0, 1);
    return corner[i] >= 97.9 && Math.abs(line.curvature[i]) < 1e-4 ? 1 : Math.sqrt(1 - used * used * 0.97);
  };
  const back = (u: Float64Array) => {
    for (let k = 2 * n - 1; k >= 0; k--) {
      const i = k % n;
      const j = (i + 1) % n;
      const a = maxBraking(cfg, u[j]) * r.brakingUse * spare(j, u[j]) + cfg.sim.gravity * grade[j];
      u[i] = Math.min(u[i], Math.sqrt(u[j] * u[j] + 2 * Math.max(a, 0.5) * ds));
    }
  };
  line.ceiling.set(corner);
  back(line.ceiling);
  for (let pass = 0; pass < 2; pass++) {
    back(v);
    for (let k = 0; k < 2 * n; k++) {
      const i = k % n;
      const j = (i + 1) % n;
      const a = maxDrive(cfg, v[i]) * r.tractionUse * spare(i, v[i]) - cfg.sim.gravity * grade[i];
      v[j] = Math.min(v[j], Math.sqrt(Math.max(v[i] * v[i] + 2 * a * ds, 16)));
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    line.accel[i] = (v[j] * v[j] - v[i] * v[i]) / (2 * ds);
  }
}
